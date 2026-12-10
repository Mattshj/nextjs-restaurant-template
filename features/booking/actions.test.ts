import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOLD_EXPIRED_MESSAGE,
  MAX_LIVE_HOLDS_PER_CLIENT,
  TOO_MANY_HOLD_ATTEMPTS_MESSAGE,
  TOO_MANY_LIVE_HOLDS_MESSAGE,
} from "@/lib/booking";
import { clientKeyFor } from "@/lib/client-key";
import type { Guest } from "@/lib/accounts";
import { createMockBookingService } from "@/lib/mock/bookings";

import {
  confirmBookingAction,
  findTablesAction,
  getBookingDefaultsAction,
  getSavedGuestDetailsAction,
  holdTableAction,
  releaseHoldAction,
} from "./actions";

// Wednesday 25 November 2026, noon.
const service = createMockBookingService({
  now: () => new Date(2026, 10, 25, 12, 0),
  delayMs: 0,
});
// Lets each test decide whether the client is over the attempt limit.
const rateLimiter = {
  consume: vi.fn<(key: string) => Promise<boolean>>(async () => true),
};
vi.mock("@/lib/services", () => ({
  getBookingService: () => service,
  getHoldRateLimiter: () => rateLimiter,
}));

// Every test is a different client, so holds from earlier tests (the
// service is shared) never count towards a later test's limits.
let clientNumber = 0;
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

// The signed-in guest, if any, as lib/accounts reads it from the session.
let currentGuest: Guest | null = null;
vi.mock("@/lib/accounts", () => ({
  getCurrentGuest: async () => currentGuest,
}));

const SECRET = "test-secret";
const clientIp = () => `203.0.113.${clientNumber}`;

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  clientNumber++;
  requestHeaders = new Headers({ "x-forwarded-for": clientIp() });
  rateLimiter.consume.mockClear();
  rateLimiter.consume.mockResolvedValue(true);
});

const search = { locationId: "downtown", date: "2026-11-27", partySize: 2 };

describe("findTablesAction", () => {
  it("returns the open times for a valid search", async () => {
    const result = await findTablesAction(search);

    expect(result.ok && result.value.length).toBeGreaterThan(0);
  });

  it.each([
    ["no input", undefined],
    ["a party size sent as text", { ...search, partySize: "2" }],
    ["an unknown location", { ...search, locationId: "nowhere" }],
    ["a party too large to book online", { ...search, partySize: 40 }],
    ["a past date", { ...search, date: "2026-11-01" }],
  ])("rejects %s as an invalid request", async (_, input) => {
    expect(await findTablesAction(input)).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });
});

describe("holdTableAction", () => {
  it("holds the table and echoes only the fields it understood", async () => {
    const result = await holdTableAction({
      ...search,
      time: "21:00",
      tableId: "T1",
    });

    expect(result.ok && result.value.request).toEqual({
      ...search,
      time: "21:00",
    });
  });

  it("reports a time another guest is holding as unavailable", async () => {
    const request = { ...search, date: "2026-11-28", time: "21:00" };
    await holdTableAction(request);

    expect(await holdTableAction(request)).toMatchObject({
      ok: false,
      error: "slot-unavailable",
    });
  });

  it("rejects a malformed time as an invalid request", async () => {
    expect(await holdTableAction({ ...search, time: "9pm" })).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });

  describe("limits per client", () => {
    const openTimes = async (date: string) => {
      const result = await findTablesAction({ ...search, date });
      return result.ok ? result.value.map((slot) => slot.time) : [];
    };

    it("holds for the client the request came from, keyed by its address", async () => {
      const holdTable = vi.spyOn(service, "holdTable");

      await holdTableAction({ ...search, date: "2026-11-29", time: "21:00" });

      const key = clientKeyFor(clientIp(), SECRET);
      expect(rateLimiter.consume).toHaveBeenCalledWith(key);
      expect(holdTable).toHaveBeenCalledWith(expect.anything(), { key });
      holdTable.mockRestore();
    });

    it("refuses a client over the attempt limit without holding anything", async () => {
      rateLimiter.consume.mockResolvedValue(false);
      const holdTable = vi.spyOn(service, "holdTable");

      const result = await holdTableAction({ ...search, time: "21:00" });

      expect(result).toEqual({
        ok: false,
        error: "hold-limit",
        message: TOO_MANY_HOLD_ATTEMPTS_MESSAGE,
      });
      expect(holdTable).not.toHaveBeenCalled();
      holdTable.mockRestore();
    });

    it("doesn't count input it can't parse as an attempt", async () => {
      await holdTableAction(undefined);
      await holdTableAction({ ...search, time: 2100 });

      expect(rateLimiter.consume).not.toHaveBeenCalled();
    });

    it(`refuses a client that already has ${MAX_LIVE_HOLDS_PER_CLIENT} live holds`, async () => {
      const date = "2026-12-01";
      const times = await openTimes(date);
      for (const time of times.slice(0, MAX_LIVE_HOLDS_PER_CLIENT)) {
        expect(await holdTableAction({ ...search, date, time })).toMatchObject({
          ok: true,
        });
      }

      const extra = { ...search, date, time: times[MAX_LIVE_HOLDS_PER_CLIENT] };
      expect(await holdTableAction(extra)).toEqual({
        ok: false,
        error: "hold-limit",
        message: TOO_MANY_LIVE_HOLDS_MESSAGE,
      });

      clientNumber++;
      requestHeaders = new Headers({ "x-forwarded-for": clientIp() });
      expect(await holdTableAction(extra)).toMatchObject({ ok: true });
    });
  });
});

describe("releaseHoldAction", () => {
  it("ignores anything but a hold id", async () => {
    const release = vi.spyOn(service, "releaseHold");

    await releaseHoldAction({ id: "hold-1" });

    expect(release).not.toHaveBeenCalled();
  });
});

describe("confirmBookingAction", () => {
  const guest = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "Window seat if possible",
  };

  async function holdId(date: string) {
    const result = await holdTableAction({ ...search, date, time: "21:00" });
    if (!result.ok) throw new Error(result.message);
    return result.value.id;
  }

  it("confirms a held table with the parsed details", async () => {
    const confirmBooking = vi.spyOn(service, "confirmBooking");
    const id = await holdId("2026-12-02");

    const result = await confirmBookingAction(id, { ...guest, isVip: true });

    expect(result).toMatchObject({
      ok: true,
      value: { id, guestName: "Alex Doe" },
    });
    expect(confirmBooking).toHaveBeenCalledWith(id, guest);
    confirmBooking.mockRestore();
  });

  it.each([
    ["missing details", undefined],
    ["an invalid email", { ...guest, email: "alex" }],
    ["a phone sent as a number", { ...guest, phone: 4165550199 }],
  ])("rejects %s as an invalid request", async (_, details) => {
    // Details are checked before the hold is looked up.
    expect(await confirmBookingAction("hold-1", details)).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });

  it("rejects a hold id that isn't a string", async () => {
    expect(await confirmBookingAction({ id: "hold-1" }, guest)).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });

  it("reports a hold that is no longer live as expired", async () => {
    expect(await confirmBookingAction("hold-missing", guest)).toEqual({
      ok: false,
      error: "hold-expired",
      message: HOLD_EXPIRED_MESSAGE,
    });
  });
});

describe("getSavedGuestDetailsAction", () => {
  const guest: Guest = {
    id: "guest-1",
    name: "Alex Doe",
    email: "alex@example.com",
    emailVerified: true,
    phone: null,
    createdAt: new Date("2026-11-01T12:00:00Z"),
    preferences: {
      reminderEmails: true,
      defaultPartySize: null,
      favouriteLocationId: null,
    },
  };

  it("gives a signed-in guest's details, with an empty phone if unset", async () => {
    currentGuest = guest;

    expect(await getSavedGuestDetailsAction()).toEqual({
      name: "Alex Doe",
      email: "alex@example.com",
      phone: "",
    });
  });

  it("gives nothing to anyone not signed in, or not yet confirmed", async () => {
    currentGuest = null;
    expect(await getSavedGuestDetailsAction()).toBeNull();

    currentGuest = { ...guest, emailVerified: false };
    expect(await getSavedGuestDetailsAction()).toBeNull();
  });
});

describe("getBookingDefaultsAction", () => {
  const guest: Guest = {
    id: "guest-1",
    name: "Alex Doe",
    email: "alex@example.com",
    emailVerified: true,
    phone: null,
    createdAt: new Date("2026-11-01T12:00:00Z"),
    preferences: {
      reminderEmails: false,
      defaultPartySize: 4,
      favouriteLocationId: "riverside",
    },
  };

  it("gives a signed-in guest's usual party size and favourite location", async () => {
    currentGuest = guest;

    expect(await getBookingDefaultsAction()).toEqual({
      partySize: 4,
      locationId: "riverside",
    });
  });

  it("gives nothing to anyone not signed in, or not yet confirmed", async () => {
    currentGuest = null;
    expect(await getBookingDefaultsAction()).toBeNull();

    currentGuest = { ...guest, emailVerified: false };
    expect(await getBookingDefaultsAction()).toBeNull();
  });
});
