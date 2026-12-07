import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BOOKING_NOT_FOUND_MESSAGE,
  TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
} from "@/lib/booking";
import { clientKeyFor } from "@/lib/client-key";
import { createMockAvailabilityService } from "@/lib/mock/availability";
import type { AvailabilityRequest } from "@/lib/types";

import {
  cancelBookingAction,
  changeBookingAction,
  findBookingAction,
  findTimesForChangeAction,
} from "./actions";

// Wednesday 25 November 2026, noon.
const service = createMockAvailabilityService({
  now: () => new Date(2026, 10, 25, 12, 0),
  delayMs: 0,
});
// Lets each test decide whether the client is over the attempt limit.
const rateLimiter = {
  consume: vi.fn<(key: string) => Promise<boolean>>(async () => true),
};
vi.mock("@/lib/availability", () => ({
  getAvailabilityService: () => service,
  getManageRateLimiter: () => rateLimiter,
}));

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

const SECRET = "test-secret";
const CLIENT_IP = "203.0.113.7";
const guest = {
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "416 555 0199",
  notes: "",
};
const search: AvailabilityRequest = {
  locationId: "downtown",
  date: "2026-11-27",
  partySize: 2,
};

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  requestHeaders = new Headers({ "x-forwarded-for": CLIENT_IP });
  rateLimiter.consume.mockClear();
  rateLimiter.consume.mockResolvedValue(true);
});

/** Books the n-th open time on the search date; returns its lookup. */
async function book(n: number) {
  const [slot] = (await service.getAvailability(search))
    .slice(n)
    .map((open) => ({ ...search, time: open.time }));
  const hold = await service.holdTable(slot);
  const booking = await service.confirmBooking(hold.id, guest);
  return { reference: booking.reference, email: guest.email };
}

describe("findBookingAction", () => {
  it("finds a booking with a reference typed the way guests see it", async () => {
    const lookup = await book(0);

    const result = await findBookingAction({
      reference: `hw-${lookup.reference.toLowerCase()}`,
      email: " ALEX@example.com ",
    });

    expect(result).toMatchObject({
      ok: true,
      value: { reference: lookup.reference, status: "confirmed" },
    });
  });

  it("counts every lookup against the client's limit", async () => {
    await findBookingAction({ reference: "7K3Q9P", email: "a@example.com" });

    expect(rateLimiter.consume).toHaveBeenCalledWith(
      clientKeyFor(CLIENT_IP, SECRET),
    );
  });

  it("answers an impossible reference like an unknown one", async () => {
    const unknown = await findBookingAction({
      reference: "7K3Q9P",
      email: "a@example.com",
    });
    const impossible = await findBookingAction({
      reference: "not-a-ref",
      email: "a@example.com",
    });

    for (const result of [unknown, impossible]) {
      expect(result).toEqual({
        ok: false,
        error: "booking-not-found",
        message: BOOKING_NOT_FOUND_MESSAGE,
      });
    }
  });

  it("rejects a lookup with the wrong shape as an invalid request", async () => {
    expect(await findBookingAction({ reference: 7 })).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });

  it("refuses once the client is over the limit, even for a real booking", async () => {
    const lookup = await book(1);
    rateLimiter.consume.mockResolvedValue(false);

    expect(await findBookingAction(lookup)).toEqual({
      ok: false,
      error: "too-many-attempts",
      message: TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
    });
  });
});

describe("changing and cancelling", () => {
  it("finds times, moves the booking and then cancels it", async () => {
    const lookup = await book(2);

    const times = await findTimesForChangeAction(lookup, {
      date: "2026-11-28",
      partySize: 4,
    });
    expect(times.ok && times.value.length).toBeGreaterThan(0);
    const time = times.ok ? times.value[0].time : "";

    expect(
      await changeBookingAction(lookup, {
        date: "2026-11-28",
        time,
        partySize: 4,
        locationId: "riverside",
      }),
    ).toMatchObject({
      ok: true,
      // The location can't be changed, whatever the input says.
      value: {
        request: { locationId: "downtown", date: "2026-11-28", time },
      },
    });

    expect(await cancelBookingAction(lookup)).toMatchObject({
      ok: true,
      value: { status: "cancelled" },
    });
    expect(await cancelBookingAction(lookup)).toMatchObject({
      ok: false,
      error: "booking-closed",
    });
  });

  it.each([
    [
      "a search with a party size sent as text",
      () =>
        findTimesForChangeAction(
          { reference: "7K3Q9P", email: "a@example.com" },
          { date: "2026-11-28", partySize: "4" },
        ),
    ],
    [
      "a change without a time",
      () =>
        changeBookingAction(
          { reference: "7K3Q9P", email: "a@example.com" },
          { date: "2026-11-28", partySize: 4 },
        ),
    ],
  ])("rejects %s before counting an attempt", async (_, act) => {
    expect(await act()).toMatchObject({ ok: false, error: "invalid-request" });
    expect(rateLimiter.consume).not.toHaveBeenCalled();
  });
});
