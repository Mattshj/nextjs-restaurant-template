import { describe, expect, it } from "vitest";

import {
  BookingRequestError,
  assertValidHoldRequest,
  assertValidRequest,
  formatPartySize,
  formatTime,
  minutesOfDay,
  minutesToTime,
  parseAvailabilityRequest,
  parseHoldRequest,
  parseIsoDate,
  parseLocationId,
  toIsoDate,
  zonedNow,
} from "./booking";

const today = "2026-11-25";
const validRequest = {
  locationId: "downtown",
  date: "2026-11-26",
  partySize: 2,
} as const;

describe("parseLocationId", () => {
  it("accepts a known location id", () => {
    expect(parseLocationId("riverside")).toBe("riverside");
  });

  it.each([["nowhere"], [""], [null], [undefined], [42]])(
    "rejects %j",
    (value) => {
      expect(parseLocationId(value)).toBeNull();
    },
  );
});

describe("toIsoDate", () => {
  it("uses the local calendar day, even late in the evening", () => {
    expect(toIsoDate(new Date(2026, 10, 25, 23, 30))).toBe("2026-11-25");
  });
});

describe("parseIsoDate", () => {
  it("parses a valid date as local midnight", () => {
    expect(parseIsoDate("2026-11-26")).toEqual(new Date(2026, 10, 26));
  });

  it.each([["2026-02-30"], ["26-11-2026"], ["2026-11-26T19:00"], [""]])(
    "returns null for %j",
    (value) => {
      expect(parseIsoDate(value)).toBeNull();
    },
  );
});

describe("formatTime", () => {
  it.each([
    ["17:30", "5:30 pm"],
    ["19:00", "7:00 pm"],
    ["12:15", "12:15 pm"],
    ["00:05", "12:05 am"],
  ])("formats %s as %s", (time, expected) => {
    expect(formatTime(time)).toBe(expected);
  });
});

describe("formatPartySize", () => {
  it("uses the singular for one guest", () => {
    expect(formatPartySize(1)).toBe("1 guest");
  });

  it("uses the plural for more guests", () => {
    expect(formatPartySize(12)).toBe("12 guests");
  });
});

describe("assertValidRequest", () => {
  it("accepts a valid request", () => {
    expect(() => assertValidRequest(validRequest, today)).not.toThrow();
  });

  it("accepts today and the last day of the booking window", () => {
    expect(() =>
      assertValidRequest({ ...validRequest, date: today }, today),
    ).not.toThrow();
    expect(() =>
      assertValidRequest({ ...validRequest, date: "2027-01-24" }, today),
    ).not.toThrow();
  });

  it.each([[0], [13], [2.5], [Number.NaN]])(
    "rejects a party size of %s",
    (partySize) => {
      expect(() =>
        assertValidRequest({ ...validRequest, partySize }, today),
      ).toThrow(BookingRequestError);
    },
  );

  it("rejects a date in the past", () => {
    expect(() =>
      assertValidRequest({ ...validRequest, date: "2026-11-24" }, today),
    ).toThrow("already passed");
  });

  it("rejects a date beyond the booking window", () => {
    expect(() =>
      assertValidRequest({ ...validRequest, date: "2027-01-25" }, today),
    ).toThrow("60 days ahead");
  });

  it("rejects a malformed date", () => {
    expect(() =>
      assertValidRequest({ ...validRequest, date: "tomorrow" }, today),
    ).toThrow(BookingRequestError);
  });
});

describe("minutesOfDay and minutesToTime", () => {
  it.each([
    ["00:00", 0],
    ["17:30", 1050],
    ["23:59", 1439],
  ])("converts %s to %i minutes and back", (time, minutes) => {
    expect(minutesOfDay(time)).toBe(minutes);
    expect(minutesToTime(minutes)).toBe(time);
  });

  it("ignores seconds, as Postgres returns times as HH:mm:ss", () => {
    expect(minutesOfDay("19:00:00")).toBe(1140);
  });
});

describe("zonedNow", () => {
  // 1 December 2026, 04:30 UTC.
  const instant = new Date("2026-12-01T04:30:00Z");

  it("gives the wall-clock date and time in the restaurant's timezone", () => {
    expect(zonedNow(instant, "UTC")).toEqual({
      date: "2026-12-01",
      minutes: 270,
    });
    expect(zonedNow(instant, "Asia/Tokyo")).toEqual({
      date: "2026-12-01",
      minutes: 13 * 60 + 30,
    });
  });

  it("rolls the date back for zones still on the previous day", () => {
    expect(zonedNow(instant, "America/Toronto")).toEqual({
      date: "2026-11-30",
      minutes: 23 * 60 + 30,
    });
  });

  it("reports midnight as 0, not 24:00", () => {
    expect(zonedNow(new Date("2026-12-01T00:00:00Z"), "UTC").minutes).toBe(0);
  });

  it("throws for an unknown timezone", () => {
    expect(() => zonedNow(instant, "Mars/Olympus")).toThrow(RangeError);
  });
});

describe("assertValidHoldRequest", () => {
  it.each(["17:30", "00:00", "23:59"])("accepts %s", (time) => {
    expect(() =>
      assertValidHoldRequest({ ...validRequest, time }, today),
    ).not.toThrow();
  });

  it.each(["7pm", "7:30", "24:00", "19:60", "19:00:00", ""])(
    "rejects the time %j",
    (time) => {
      expect(() =>
        assertValidHoldRequest({ ...validRequest, time }, today),
      ).toThrow(BookingRequestError);
    },
  );

  it("still applies the search rules", () => {
    expect(() =>
      assertValidHoldRequest(
        { ...validRequest, partySize: 0, time: "19:00" },
        today,
      ),
    ).toThrow(BookingRequestError);
  });
});

describe("parseAvailabilityRequest", () => {
  it("copies only the known fields", () => {
    expect(
      parseAvailabilityRequest({ ...validRequest, tableId: "T1" }),
    ).toEqual(validRequest);
  });

  it.each([
    ["null", null],
    ["a string", "downtown"],
    ["an unknown location", { ...validRequest, locationId: "nowhere" }],
    ["a missing date", { locationId: "downtown", partySize: 2 }],
    ["a numeric date", { ...validRequest, date: 20261126 }],
    ["a party size sent as text", { ...validRequest, partySize: "2" }],
  ])("rejects %s", (_, input) => {
    expect(() => parseAvailabilityRequest(input)).toThrow(BookingRequestError);
  });
});

describe("parseHoldRequest", () => {
  it("adds the start time", () => {
    expect(parseHoldRequest({ ...validRequest, time: "19:00" })).toEqual({
      ...validRequest,
      time: "19:00",
    });
  });

  it.each([[undefined], [1900]])("rejects the time %j", (time) => {
    expect(() => parseHoldRequest({ ...validRequest, time })).toThrow(
      BookingRequestError,
    );
  });
});
