import { describe, expect, it } from "vitest";

import { dayHref, parseDayParams, shiftDate } from "./day";

describe("parseDayParams", () => {
  it("reads a known location and a valid date", () => {
    expect(
      parseDayParams({ location: "riverside", date: "2026-12-09" }),
    ).toEqual({ locationId: "riverside", date: "2026-12-09" });
  });

  it("uses the first value when a parameter is repeated", () => {
    expect(
      parseDayParams({
        location: ["old-town", "riverside"],
        date: ["2026-12-09", "2026-12-10"],
      }),
    ).toEqual({ locationId: "old-town", date: "2026-12-09" });
  });

  it.each([
    ["nothing", {}],
    [
      "an unknown location and a malformed date",
      { location: "nowhere", date: "9 Dec" },
    ],
    ["an impossible date", { date: "2026-02-30" }],
  ])("falls back to the default location and today for %s", (_, params) => {
    expect(parseDayParams(params)).toEqual({
      locationId: "downtown",
      date: null,
    });
  });
});

describe("dayHref", () => {
  it("links to the dashboard for a location and date", () => {
    expect(dayHref("old-town", "2026-12-09")).toBe(
      "/host?location=old-town&date=2026-12-09",
    );
  });
});

describe("shiftDate", () => {
  it("moves across month and year ends", () => {
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("rejects a malformed date", () => {
    expect(() => shiftDate("tomorrow", 1)).toThrow(RangeError);
  });
});
