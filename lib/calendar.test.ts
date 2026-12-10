import { describe, expect, it } from "vitest";

import {
  bookingCalendarEvent,
  calendarFile,
  calendarFileName,
  escapeText,
  foldLine,
  zonedTimeToUtc,
  type CalendarEvent,
} from "./calendar";

const octets = (line: string) => new TextEncoder().encode(line).length;

describe("zonedTimeToUtc", () => {
  it("converts a wall-clock time in winter and in summer", () => {
    expect(zonedTimeToUtc("2026-12-04", "19:00", "Europe/London")).toEqual(
      new Date("2026-12-04T19:00:00Z"),
    );
    expect(zonedTimeToUtc("2026-07-04", "19:00", "Europe/London")).toEqual(
      new Date("2026-07-04T18:00:00Z"),
    );
    expect(zonedTimeToUtc("2026-12-04", "19:00", "America/Toronto")).toEqual(
      new Date("2026-12-05T00:00:00Z"),
    );
  });

  it("uses the offset after a daylight-saving change, not before it", () => {
    // Clocks went back at 02:00 on 1 November 2026 in Toronto (UTC-4 to -5).
    expect(zonedTimeToUtc("2026-11-01", "19:00", "America/Toronto")).toEqual(
      new Date("2026-11-02T00:00:00Z"),
    );
    // Clocks went forward at 01:00 UTC on 29 March 2026 in London.
    expect(zonedTimeToUtc("2026-03-29", "12:00", "Europe/London")).toEqual(
      new Date("2026-03-29T11:00:00Z"),
    );
  });

  it("works for timezones with a half-hour offset", () => {
    expect(zonedTimeToUtc("2026-12-04", "19:00", "Asia/Kolkata")).toEqual(
      new Date("2026-12-04T13:30:00Z"),
    );
  });
});

describe("escapeText", () => {
  it("escapes backslashes, semicolons, commas and newlines", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });
});

describe("foldLine", () => {
  it("leaves a short line alone", () => {
    expect(foldLine("SUMMARY:Table")).toBe("SUMMARY:Table");
  });

  it("folds long lines at 75 octets, continuing with a space", () => {
    const folded = foldLine(`DESCRIPTION:${"x".repeat(200)}`);
    const lines = folded.split("\r\n");

    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(octets(line)).toBeLessThanOrEqual(75);
    expect(lines.slice(1).every((line) => line.startsWith(" "))).toBe(true);
    expect(lines.map((line, i) => (i ? line.slice(1) : line)).join("")).toBe(
      `DESCRIPTION:${"x".repeat(200)}`,
    );
  });

  it("never splits a multi-byte character", () => {
    const line = `SUMMARY:${"é€🍷".repeat(30)}`;
    const lines = foldLine(line).split("\r\n");

    for (const part of lines) {
      expect(octets(part)).toBeLessThanOrEqual(75);
      expect(part).not.toContain("�");
    }
    expect(lines.map((part, i) => (i ? part.slice(1) : part)).join("")).toBe(
      line,
    );
  });
});

describe("calendarFile", () => {
  const event: CalendarEvent = {
    uid: "7K3Q9P@hearthwick.example",
    stamp: new Date("2026-12-01T09:30:00Z"),
    start: new Date("2026-12-04T19:00:00Z"),
    end: new Date("2026-12-04T21:00:00Z"),
    summary: "Table at Hearthwick Downtown",
    description: "Party of 2, reference HW-7K3Q9P",
    url: "https://hearthwick.example/manage-booking",
  };

  it("writes one event with UTC times and CRLF line endings", () => {
    const file = calendarFile(event);

    expect(file.endsWith("\r\n")).toBe(true);
    expect(file.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(file.split("\r\n")).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Hearthwick//Bookings//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:7K3Q9P@hearthwick.example",
      "DTSTAMP:20261201T093000Z",
      "DTSTART:20261204T190000Z",
      "DTEND:20261204T210000Z",
      "SUMMARY:Table at Hearthwick Downtown",
      "DESCRIPTION:Party of 2\\, reference HW-7K3Q9P",
      "URL:https://hearthwick.example/manage-booking",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("leaves out the URL when there is none", () => {
    expect(calendarFile({ ...event, url: undefined })).not.toContain("URL:");
  });
});

describe("bookingCalendarEvent", () => {
  it("covers the seating in the location's timezone, with the reference", () => {
    const event = bookingCalendarEvent(
      {
        reference: "7K3Q9P",
        request: {
          locationId: "riverside",
          date: "2026-07-04",
          time: "19:30",
          partySize: 4,
        },
        seating: { endTime: "21:30", timeZone: "Europe/London" },
      },
      "Riverside",
      new URL("https://hearthwick.example"),
      new Date("2026-07-01T08:00:00Z"),
    );

    expect(event).toEqual({
      uid: "7K3Q9P@hearthwick.example",
      stamp: new Date("2026-07-01T08:00:00Z"),
      start: new Date("2026-07-04T18:30:00Z"),
      end: new Date("2026-07-04T20:30:00Z"),
      summary: "Table at Hearthwick Riverside",
      description:
        "4 guests, booking reference HW-7K3Q9P.\nTo change or cancel, go to https://hearthwick.example/manage-booking and enter your reference and email.",
      url: "https://hearthwick.example/manage-booking",
    });
  });

  it("names the file after the reference", () => {
    expect(calendarFileName("7K3Q9P")).toBe("hearthwick-7k3q9p.ics");
  });
});
