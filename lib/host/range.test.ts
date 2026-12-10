import { describe, expect, it } from "vitest";

import {
  formatRange,
  insightsHref,
  parseInsightsLocation,
  parseInsightsRange,
  RANGE_BACKWARDS_MESSAGE,
  RANGE_INCOMPLETE_MESSAGE,
  RANGE_TOO_LONG_MESSAGE,
} from "./range";

const today = "2026-12-10";
const lastFourWeeks = { from: "2026-11-13", to: today };

describe("parseInsightsLocation", () => {
  it("reads a known location, or falls back to the default", () => {
    expect(parseInsightsLocation({ location: "old-town" })).toBe("old-town");
    expect(parseInsightsLocation({ location: ["riverside", "x"] })).toBe(
      "riverside",
    );
    expect(parseInsightsLocation({ location: "nowhere" })).toBe("downtown");
    expect(parseInsightsLocation({})).toBe("downtown");
  });
});

describe("parseInsightsRange", () => {
  it("defaults to the last 28 days, today included", () => {
    expect(parseInsightsRange({}, today)).toEqual({
      ...lastFourWeeks,
      error: null,
    });
    expect(parseInsightsRange({ from: "", to: " " }, today)).toEqual({
      ...lastFourWeeks,
      error: null,
    });
  });

  it("takes a valid range, from a single day up to 366 days", () => {
    expect(parseInsightsRange({ from: today, to: today }, today)).toEqual({
      from: today,
      to: today,
      error: null,
    });
    expect(
      parseInsightsRange({ from: "2025-01-01", to: "2026-01-01" }, today),
    ).toEqual({ from: "2025-01-01", to: "2026-01-01", error: null });
    // A leap year's 366 days.
    expect(
      parseInsightsRange({ from: "2028-01-01", to: "2028-12-31" }, today),
    ).toMatchObject({ error: null });
  });

  it("falls back to the default, saying why, for a range it can't use", () => {
    for (const [params, error] of [
      [{ from: "2026-11-01" }, RANGE_INCOMPLETE_MESSAGE],
      [{ from: "2026-11-01", to: "next week" }, RANGE_INCOMPLETE_MESSAGE],
      [{ from: "2026-02-30", to: "2026-03-01" }, RANGE_INCOMPLETE_MESSAGE],
      [{ from: "2026-11-02", to: "2026-11-01" }, RANGE_BACKWARDS_MESSAGE],
      [{ from: "2025-01-01", to: "2026-01-02" }, RANGE_TOO_LONG_MESSAGE],
    ] as const) {
      expect(parseInsightsRange(params, today)).toEqual({
        ...lastFourWeeks,
        error,
      });
    }
  });

  it("counts days by the calendar, across a clock change", () => {
    // 1 November 2026 is the day the clocks go back in North America.
    expect(
      parseInsightsRange({ from: "2025-11-01", to: "2026-11-01" }, today),
    ).toMatchObject({ error: null });
    expect(
      parseInsightsRange({ from: "2025-10-31", to: "2026-11-01" }, today),
    ).toMatchObject({ error: RANGE_TOO_LONG_MESSAGE });
  });
});

describe("formatRange and insightsHref", () => {
  it("says the range briefly", () => {
    expect(formatRange("2026-11-01", "2026-11-28")).toBe("1 Nov – 28 Nov 2026");
    expect(formatRange("2025-12-15", "2026-01-14")).toBe(
      "15 Dec 2025 – 14 Jan 2026",
    );
    expect(formatRange("2026-11-01", "2026-11-01")).toBe("1 Nov 2026");
  });

  it("links to a location and range", () => {
    expect(
      insightsHref({
        locationId: "old-town",
        from: "2026-11-01",
        to: "2026-11-28",
      }),
    ).toBe("/host/insights?location=old-town&from=2026-11-01&to=2026-11-28");
  });
});
