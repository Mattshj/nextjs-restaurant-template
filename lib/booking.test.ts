import { describe, expect, it } from "vitest";

import {
  BOOKING_NOT_FOUND_MESSAGE,
  BookingNotFoundError,
  BookingRequestError,
  TooManyAttemptsError,
  messageForGuest,
  parseBookingChange,
  parseBookingLookup,
  parseChangeSearch,
  parseReference,
  assertValidHoldRequest,
  assertValidRequest,
  formatPartySize,
  formatReference,
  formatTime,
  minutesOfDay,
  minutesToTime,
  generateReference,
  parseGuestDetails,
  validateGuestDetails,
  parseAvailabilityRequest,
  parseHoldRequest,
  parseIsoDate,
  parseLocationId,
  parsePartySize,
  toIsoDate,
  orderAccountBookings,
  relativeDay,
  zonedNow,
} from "./booking";
import type { ManagedBooking } from "./types";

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

describe("relativeDay", () => {
  const toronto = "America/Toronto";

  it("counts calendar days from today, where the restaurant is", () => {
    // Thursday 3 December 2026, 2:00 pm in Toronto.
    const now = new Date("2026-12-03T19:00:00Z");

    expect(relativeDay("2026-12-03", now, toronto)).toBe("today");
    expect(relativeDay("2026-12-04", now, toronto)).toBe("tomorrow");
    expect(relativeDay("2026-12-06", now, toronto)).toBe("in 3 days");
    expect(relativeDay("2027-01-02", now, toronto)).toBe("in 30 days");
    expect(relativeDay("2026-12-02", now, toronto)).toBe("yesterday");
    expect(relativeDay("2026-11-30", now, toronto)).toBe("3 days ago");
  });

  it("turns over at the restaurant's midnight, not the server's or UTC's", () => {
    // 11:59 pm on 3 December in Toronto: already the 4th in UTC.
    const beforeMidnight = new Date("2026-12-04T04:59:00Z");
    expect(relativeDay("2026-12-04", beforeMidnight, toronto)).toBe("tomorrow");
    expect(relativeDay("2026-12-04", beforeMidnight, "UTC")).toBe("today");

    // A minute later it's the 4th in Toronto too.
    const midnight = new Date("2026-12-04T05:00:00Z");
    expect(relativeDay("2026-12-04", midnight, toronto)).toBe("today");
    expect(relativeDay("2026-12-05", midnight, toronto)).toBe("tomorrow");
  });

  it("isn't moved by a clock change in between", () => {
    // Clocks go forward at 2:00 am on 8 March 2026 in Toronto: that day
    // has 23 hours. 11:30 pm on the 7th, in standard time.
    const springEve = new Date("2026-03-08T04:30:00Z");
    expect(relativeDay("2026-03-08", springEve, toronto)).toBe("tomorrow");
    expect(relativeDay("2026-03-09", springEve, toronto)).toBe("in 2 days");

    // 11:30 pm on the 8th, now in daylight time.
    const springNight = new Date("2026-03-09T03:30:00Z");
    expect(relativeDay("2026-03-09", springNight, toronto)).toBe("tomorrow");

    // Clocks go back on 1 November 2026: that day has 25 hours.
    // 12:30 am on the 1st, still in daylight time.
    const autumnStart = new Date("2026-11-01T04:30:00Z");
    expect(relativeDay("2026-11-01", autumnStart, toronto)).toBe("today");
    expect(relativeDay("2026-11-02", autumnStart, toronto)).toBe("tomorrow");
    // 11:30 pm on the 1st, in standard time.
    const autumnEnd = new Date("2026-11-02T04:30:00Z");
    expect(relativeDay("2026-11-01", autumnEnd, toronto)).toBe("today");
  });

  it("throws for an unknown timezone", () => {
    expect(() => relativeDay("2026-12-04", new Date(), "Mars/Olympus")).toThrow(
      RangeError,
    );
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

describe("validateGuestDetails", () => {
  const valid = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "+1 (416) 555-0199",
    notes: "",
  };

  it("accepts valid details and trims surrounding spaces", () => {
    expect(
      validateGuestDetails({
        ...valid,
        name: "  Alex Doe ",
        notes: " A high chair, please. ",
      }),
    ).toEqual({
      details: { ...valid, notes: "A high chair, please." },
      errors: {},
    });
  });

  it("asks for every required field", () => {
    const { errors } = validateGuestDetails({
      name: " ",
      email: "",
      phone: "",
      notes: "",
    });

    expect(Object.keys(errors)).toEqual(["name", "email", "phone"]);
  });

  it.each([
    ["email", "alex@example", /name@example.com/],
    ["email", "alex example.com", /name@example.com/],
    ["phone", "555-019", /7 to 15 digits/],
    ["phone", "+1 416 555 0199 1234 5", /7 to 15 digits/],
    ["phone", "call me", /7 to 15 digits/],
    ["name", "x".repeat(101), /100 characters/],
    ["notes", "x".repeat(501), /500 characters/],
  ] as const)("rejects %s %j", (field, value, message) => {
    const { errors } = validateGuestDetails({ ...valid, [field]: value });

    expect(errors[field]).toMatch(message);
  });
});

describe("parseGuestDetails", () => {
  const input = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
  };

  it("treats missing special requests as none and drops unknown fields", () => {
    expect(parseGuestDetails({ ...input, admin: true })).toEqual({
      ...input,
      notes: "",
    });
  });

  it.each([
    ["no input", undefined],
    ["a phone sent as a number", { ...input, phone: 4165550199 }],
    ["a missing email", { ...input, email: undefined }],
  ])("rejects %s", (_, value) => {
    expect(() => parseGuestDetails(value)).toThrow(BookingRequestError);
  });

  it("rejects details that break a rule, with the rule's message", () => {
    expect(() => parseGuestDetails({ ...input, email: "alex" })).toThrow(
      "Enter an email address like name@example.com.",
    );
  });
});

describe("booking references", () => {
  it("are six characters with no 0, O, 1 or I to misread", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateReference()).toMatch(/^[2-9A-HJ-NP-Z]{6}$/);
    }
  });

  it("are random, so they rarely repeat", () => {
    const references = new Set(
      Array.from({ length: 1000 }, () => generateReference()),
    );

    expect(references.size).toBeGreaterThan(995);
  });

  it("are shown with the Hearthwick prefix", () => {
    expect(formatReference("7K3Q9P")).toBe("HW-7K3Q9P");
  });
});

describe("parseReference", () => {
  it.each([
    ["7K3Q9P", "7K3Q9P"],
    ["7k3q9p", "7K3Q9P"],
    ["HW-7K3Q9P", "7K3Q9P"],
    ["hw-7k3q9p", "7K3Q9P"],
    [" HW 7K3Q9P ", "7K3Q9P"],
    ["HW7K3Q9P", "7K3Q9P"],
    // A reference that itself starts with H and W keeps them.
    ["HW3Q9P", "HW3Q9P"],
    ["HW-HW3Q9P", "HW3Q9P"],
  ])("reads %j as %j", (input, expected) => {
    expect(parseReference(input)).toBe(expected);
  });

  it.each([
    ["empty", ""],
    ["too short", "7K3Q9"],
    ["too long", "7K3Q9PX"],
    ["with letters the alphabet leaves out (O, I, 0, 1)", "7K3QO1"],
    ["with another prefix", "XY-7K3Q9P"],
  ])("rejects a reference that is %s", (_, input) => {
    expect(parseReference(input)).toBeNull();
  });

  it("reads a pickup order's prefix only when asked to", () => {
    expect(parseReference("pu-7k3q9p", "PU")).toBe("7K3Q9P");
    expect(parseReference("PU-7K3Q9P")).toBeNull();
    expect(parseReference("HW-7K3Q9P", "PU")).toBeNull();
  });
});

describe("parseBookingLookup", () => {
  it("normalises the reference and trims the email", () => {
    expect(
      parseBookingLookup({
        reference: "hw-7k3q9p",
        email: " ada@example.com ",
      }),
    ).toEqual({ reference: "7K3Q9P", email: "ada@example.com" });
  });

  it.each([
    ["an impossible reference", { reference: "nope", email: "a@example.com" }],
    ["an empty email", { reference: "7K3Q9P", email: "  " }],
  ])(
    "answers %s as not found, like a lookup that matches nothing",
    (_, input) => {
      expect(() => parseBookingLookup(input)).toThrow(BookingNotFoundError);
      expect(() => parseBookingLookup(input)).toThrow(
        BOOKING_NOT_FOUND_MESSAGE,
      );
    },
  );

  it.each([
    ["no input", undefined],
    ["a missing email", { reference: "7K3Q9P" }],
    ["a reference sent as a number", { reference: 123456, email: "a@b.co" }],
  ])("rejects %s as an invalid request", (_, input) => {
    expect(() => parseBookingLookup(input)).toThrow(BookingRequestError);
  });
});

describe("parseChangeSearch and parseBookingChange", () => {
  const change = { date: "2026-11-27", partySize: 4, time: "19:00" };

  it("keep only the fields they know", () => {
    expect(parseChangeSearch({ ...change, tableId: "T1" })).toEqual({
      date: "2026-11-27",
      partySize: 4,
    });
    expect(parseBookingChange({ ...change, locationId: "riverside" })).toEqual(
      change,
    );
  });

  it.each([
    ["no input", undefined],
    ["a party size sent as text", { ...change, partySize: "4" }],
    ["a date sent as a number", { ...change, date: 20261127 }],
  ])("reject %s", (_, input) => {
    expect(() => parseChangeSearch(input)).toThrow(BookingRequestError);
    expect(() => parseBookingChange(input)).toThrow(BookingRequestError);
  });

  it("requires a time for a change", () => {
    const search: Partial<typeof change> = { ...change };
    delete search.time;
    expect(() => parseBookingChange(search)).toThrow(BookingRequestError);
  });
});

describe("messageForGuest", () => {
  it("passes booking errors' messages through", () => {
    expect(messageForGuest(new BookingNotFoundError("Not found."))).toBe(
      "Not found.",
    );
    expect(messageForGuest(new TooManyAttemptsError("Slow down."))).toBe(
      "Slow down.",
    );
  });

  it("hides anything else behind a generic message", () => {
    expect(messageForGuest(new Error("connect ECONNREFUSED 10.0.0.5"))).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

describe("orderAccountBookings", () => {
  const booking = (
    reference: string,
    date: string,
    time: string,
    canChange: boolean,
  ): ManagedBooking => ({
    reference,
    status: canChange ? "confirmed" : "cancelled",
    request: { locationId: "downtown", date, time, partySize: 2 },
    guestName: "Alex Doe",
    canChange,
    seating: { endTime: "21:00", timeZone: "Europe/London" },
  });

  it("puts upcoming bookings first, soonest first, then the rest latest first", () => {
    const ordered = orderAccountBookings([
      booking("PAST01", "2026-11-01", "19:00", false),
      booking("NEXT02", "2026-12-20", "18:00", true),
      booking("CANC03", "2026-12-24", "19:00", false),
      booking("NEXT01", "2026-12-20", "17:30", true),
      booking("PAST02", "2026-11-01", "21:00", false),
    ]);

    expect(ordered.map((item) => item.reference)).toEqual([
      "NEXT01",
      "NEXT02",
      "CANC03",
      "PAST02",
      "PAST01",
    ]);
  });

  it("leaves the list it was given alone", () => {
    const list = [
      booking("B", "2026-12-21", "19:00", true),
      booking("A", "2026-12-20", "19:00", true),
    ];

    orderAccountBookings(list);

    expect(list.map((item) => item.reference)).toEqual(["B", "A"]);
  });
});

describe("parsePartySize", () => {
  it("accepts whole numbers the online booking takes", () => {
    expect(parsePartySize("1")).toBe(1);
    expect(parsePartySize(" 12 ")).toBe(12);
    expect(parsePartySize(4)).toBe(4);
  });

  it("rejects anything else", () => {
    for (const value of ["0", "13", "2.5", "-2", "2e1", "", "two", null, {}]) {
      expect(parsePartySize(value)).toBeNull();
    }
  });
});
