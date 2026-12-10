import { formatPartySize, formatReference } from "@/lib/booking";
import type { BookingSeating, HoldRequest } from "@/lib/types";

/*
 * Calendar files (iCalendar, RFC 5545) for a booking, so a guest can add
 * it to their calendar. Written by hand rather than with a library: one
 * event needs only a few properties, and the rules that matter (escaping,
 * line folding, CRLF, UTC times) are tested here.
 */

/** What a calendar event for a booking needs. */
export type CalendarEvent = {
  /** Unique and stable for the booking, so adding it twice updates it. */
  uid: string;
  /** When the file was made. */
  stamp: Date;
  start: Date;
  end: Date;
  summary: string;
  description: string;
  /** A page about the event, e.g. where to manage the booking. */
  url?: string;
};

/** The UTC offset of `timeZone` at `instant`, in minutes (east positive). */
function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  const wallAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return Math.round((wallAsUtc - instant.getTime()) / 60_000);
}

/**
 * The instant a wall-clock time happens in an IANA timezone, e.g. 19:00 on
 * 4 December in Europe/London. Correct on either side of a daylight-saving
 * change: the offset is looked up for the answer, not for the guess. A time
 * skipped by a spring-forward gap resolves to the instant an hour later.
 *
 * @param date - `YYYY-MM-DD`.
 * @param time - `HH:mm`.
 */
export function zonedTimeToUtc(
  date: string,
  time: string,
  timeZone: string,
): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const guess = wall - offsetMinutes(new Date(wall), timeZone) * 60_000;
  return new Date(wall - offsetMinutes(new Date(guess), timeZone) * 60_000);
}

/** A UTC date-time as iCalendar writes it, e.g. `20261204T190000Z`. */
function utcStamp(instant: Date): string {
  return `${instant.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

/** Escapes a TEXT value: backslash, semicolon, comma and newlines. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

const MAX_LINE_OCTETS = 75;
const encoder = new TextEncoder();

/**
 * Folds a content line so no line is longer than 75 octets: each
 * continuation starts with a space. Splits between characters, never
 * inside a multi-byte one.
 */
export function foldLine(line: string): string {
  const lines: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines spend one octet on their leading space.
    const limit = lines.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (octets + size > limit) {
      lines.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  lines.push(current);
  return lines.join("\r\n ");
}

/** The iCalendar file for one event, with CRLF line endings. */
export function calendarFile(event: CalendarEvent): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hearthwick//Bookings//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${utcStamp(event.stamp)}`,
    `DTSTART:${utcStamp(event.start)}`,
    `DTEND:${utcStamp(event.end)}`,
    `SUMMARY:${escapeText(event.summary)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    ...(event.url ? [`URL:${event.url}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

/** What a booking's calendar event is made from. */
export type CalendarBooking = {
  reference: string;
  request: HoldRequest;
  seating: BookingSeating;
};

/**
 * The calendar event for a booking at a Hearthwick location: the seating's
 * start and end in the location's timezone, the party and reference, and
 * where to manage it. No address while addresses are placeholders.
 *
 * @param siteUrl - the site's origin, for the UID and the manage link.
 */
export function bookingCalendarEvent(
  booking: CalendarBooking,
  locationName: string,
  siteUrl: URL,
  now: Date = new Date(),
): CalendarEvent {
  const { request, seating } = booking;
  const manageUrl = new URL("/manage-booking", siteUrl).href;
  return {
    uid: `${booking.reference}@${siteUrl.host}`,
    stamp: now,
    start: zonedTimeToUtc(request.date, request.time, seating.timeZone),
    end: zonedTimeToUtc(request.date, seating.endTime, seating.timeZone),
    summary: `Table at Hearthwick ${locationName}`,
    description: [
      `${formatPartySize(request.partySize)}, booking reference ${formatReference(booking.reference)}.`,
      `To change or cancel, go to ${manageUrl} and enter your reference and email.`,
    ].join("\n"),
    url: manageUrl,
  };
}

/** The file name a booking's calendar file is saved as. */
export function calendarFileName(reference: string): string {
  return `hearthwick-${reference.toLowerCase()}.ics`;
}
