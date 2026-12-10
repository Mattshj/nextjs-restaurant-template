import { describe, expect, it } from "vitest";

import {
  BOOKING_CANCELLED_MESSAGE,
  BOOKING_STARTED_MESSAGE,
  BookingClosedError,
  BookingNotFoundError,
  BookingRequestError,
  HoldExpiredError,
  HoldLimitError,
  MAX_LIVE_HOLDS_PER_CLIENT,
  minutesOfDay,
  minutesToTime,
  SlotUnavailableError,
} from "@/lib/booking";
import type { AvailabilityRequest, BookingService } from "@/lib/types";

import { createMockBookingService } from "./bookings";

// Wednesday 25 November 2026, noon.
const noon = new Date(2026, 10, 25, 12, 0);

function serviceAt(now: Date) {
  return createMockBookingService({ now: () => now, delayMs: 0 });
}

const tomorrowForTwo: AvailabilityRequest = {
  locationId: "downtown",
  date: "2026-11-26",
  partySize: 2,
};

const times = (slots: { time: string }[]) => slots.map((slot) => slot.time);

describe("mock booking service", () => {
  it("returns evening times in order, the same ones on every call", async () => {
    const service = serviceAt(noon);

    const first = times(await service.getAvailability(tomorrowForTwo));
    const second = times(await service.getAvailability(tomorrowForTwo));

    expect(first.length).toBeGreaterThan(0);
    expect(first).toEqual([...first].sort());
    expect(second).toEqual(first);
  });

  it("offers fewer times to large parties than to couples", async () => {
    const service = serviceAt(noon);

    const couple = await service.getAvailability(tomorrowForTwo);
    const group = await service.getAvailability({
      ...tomorrowForTwo,
      partySize: 10,
    });

    expect(group.length).toBeLessThan(couple.length);
  });

  it("needs 30 minutes' notice for same-day bookings", async () => {
    const service = serviceAt(new Date(2026, 10, 25, 18, 40));

    const slots = await service.getAvailability({
      ...tomorrowForTwo,
      date: "2026-11-25",
    });

    expect(slots.length).toBeGreaterThan(0);
    expect(times(slots).every((time) => time >= "19:10")).toBe(true);
  });

  it("has no tables at Old Town on a Monday", async () => {
    const service = serviceAt(noon);

    const slots = await service.getAvailability({
      locationId: "old-town",
      date: "2026-11-30", // a Monday
      partySize: 2,
    });

    expect(slots).toEqual([]);
  });

  it("rejects invalid requests", async () => {
    const service = serviceAt(noon);

    await expect(
      service.getAvailability({ ...tomorrowForTwo, date: "2026-11-24" }),
    ).rejects.toThrow(BookingRequestError);
    await expect(
      service.getAvailability({ ...tomorrowForTwo, partySize: 13 }),
    ).rejects.toThrow(BookingRequestError);
  });

  it("holds an open table for 10 minutes", async () => {
    const service = serviceAt(noon);
    const [slot] = await service.getAvailability(tomorrowForTwo);

    const hold = await service.holdTable({
      ...tomorrowForTwo,
      time: slot.time,
    });

    expect(hold.request.time).toBe(slot.time);
    expect(hold.expiresAt).toEqual(new Date(2026, 10, 25, 12, 10));
  });

  it("refuses to hold a time that isn't open", async () => {
    const service = serviceAt(noon);

    await expect(
      service.holdTable({ ...tomorrowForTwo, time: "23:45" }),
    ).rejects.toThrow(SlotUnavailableError);
  });

  describe("holds", () => {
    async function firstOpenSlot(service = serviceAt(noon)) {
      const [slot] = await service.getAvailability(tomorrowForTwo);
      return { ...tomorrowForTwo, time: slot.time };
    }

    it("won't hold a table that another hold already has", async () => {
      const service = serviceAt(noon);
      const slot = await firstOpenSlot(service);
      await service.holdTable(slot);

      await expect(
        service.holdTable({ ...slot, partySize: 4 }),
      ).rejects.toThrow(SlotUnavailableError);
    });

    it("frees the table when the hold is released", async () => {
      const service = serviceAt(noon);
      const slot = await firstOpenSlot(service);
      const hold = await service.holdTable(slot);

      await service.releaseHold(hold.id);

      await expect(service.holdTable(slot)).resolves.toMatchObject({
        request: slot,
      });
    });

    it("frees the table once the hold expires", async () => {
      let clock = noon;
      const service = createMockBookingService({
        now: () => clock,
        delayMs: 0,
      });
      const slot = await firstOpenSlot(service);
      await service.holdTable(slot);

      clock = new Date(2026, 10, 25, 12, 10); // exactly 10 minutes later

      await expect(service.holdTable(slot)).resolves.toBeDefined();
    });

    it("gives every hold its own id", async () => {
      const service = serviceAt(noon);
      const slot = await firstOpenSlot(service);
      const first = await service.holdTable(slot);
      await service.releaseHold(first.id);

      const second = await service.holdTable(slot);

      expect(second.id).not.toBe(first.id);
    });

    describe(`per client (at most ${MAX_LIVE_HOLDS_PER_CLIENT} live holds)`, () => {
      const guest = { key: "guest" };

      async function openSlots(service: ReturnType<typeof serviceAt>) {
        const slots = await service.getAvailability(tomorrowForTwo);
        return slots.map((slot) => ({ ...tomorrowForTwo, time: slot.time }));
      }

      async function holdUpToCap(service: ReturnType<typeof serviceAt>) {
        const slots = await openSlots(service);
        const holds = [];
        for (const slot of slots.slice(0, MAX_LIVE_HOLDS_PER_CLIENT)) {
          holds.push(await service.holdTable(slot, guest));
        }
        return { holds, nextSlot: slots[MAX_LIVE_HOLDS_PER_CLIENT] };
      }

      it("refuses another hold once the client is at the cap", async () => {
        const service = serviceAt(noon);
        const { nextSlot } = await holdUpToCap(service);

        await expect(service.holdTable(nextSlot, guest)).rejects.toThrow(
          HoldLimitError,
        );
        await expect(
          service.holdTable(nextSlot, { key: "another guest" }),
        ).resolves.toBeDefined();
        await expect(service.holdTable(nextSlot)).rejects.toThrow(
          SlotUnavailableError,
        );
      });

      it("counts only live holds: released and expired ones free a place", async () => {
        let clock = noon;
        const service = createMockBookingService({
          now: () => clock,
          delayMs: 0,
        });
        const { holds, nextSlot } = await holdUpToCap(service);

        await service.releaseHold(holds[0].id);
        await expect(service.holdTable(nextSlot, guest)).resolves.toBeDefined();

        clock = new Date(2026, 10, 25, 12, 10);
        const [slot] = await openSlots(service);
        await expect(service.holdTable(slot, guest)).resolves.toBeDefined();
      });
    });

    describe("confirmBooking", () => {
      const guest = {
        name: "Alex Doe",
        email: "alex@example.com",
        phone: "416 555 0199",
        notes: "",
      };

      it("turns a live hold into a booking with a reference", async () => {
        const service = serviceAt(noon);
        const slot = await firstOpenSlot(service);
        const hold = await service.holdTable(slot);

        const booking = await service.confirmBooking(hold.id, guest);

        expect(booking).toEqual({
          id: hold.id,
          reference: expect.stringMatching(/^[2-9A-HJ-NP-Z]{6}$/),
          request: slot,
          guestName: "Alex Doe",
          seating: {
            endTime: minutesToTime(minutesOfDay(slot.time) + 120),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        });
      });

      it("keeps the slot taken, even if the old hold id is released", async () => {
        const service = serviceAt(noon);
        const slot = await firstOpenSlot(service);
        const hold = await service.holdTable(slot);
        await service.confirmBooking(hold.id, guest);

        await service.releaseHold(hold.id);

        await expect(service.holdTable(slot)).rejects.toThrow(
          SlotUnavailableError,
        );
      });

      it("refuses an unknown, released, expired or already confirmed hold", async () => {
        let clock = noon;
        const service = createMockBookingService({
          now: () => clock,
          delayMs: 0,
        });
        // The mock has one table per time, so each hold takes its own time.
        const [first, second, third] = (
          await service.getAvailability(tomorrowForTwo)
        ).map((slot) => ({ ...tomorrowForTwo, time: slot.time }));
        const confirmed = await service.holdTable(first);
        await service.confirmBooking(confirmed.id, guest);
        const released = await service.holdTable(second);
        await service.releaseHold(released.id);
        const expiring = await service.holdTable(third);
        clock = new Date(2026, 10, 25, 12, 10);

        for (const id of [
          "hold-missing",
          released.id,
          expiring.id,
          confirmed.id,
        ]) {
          await expect(service.confirmBooking(id, guest)).rejects.toThrow(
            HoldExpiredError,
          );
        }
      });
    });

    it("treats releasing an unknown hold as a no-op", async () => {
      await expect(
        serviceAt(noon).releaseHold("hold-missing"),
      ).resolves.toBeUndefined();
    });
  });
});

describe("mock manage booking", () => {
  const guest = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "",
  };

  /** Books the n-th open slot tomorrow; returns its lookup and every open slot. */
  async function bookTomorrow(service: BookingService, n = 0) {
    const slots = (await service.getAvailability(tomorrowForTwo)).map(
      (slot) => ({ ...tomorrowForTwo, time: slot.time }),
    );
    const hold = await service.holdTable(slots[n]);
    const booking = await service.confirmBooking(hold.id, guest);
    const lookup = { reference: booking.reference, email: guest.email };
    return { lookup, booking, slots };
  }

  it("finds a booking by reference and email in any case", async () => {
    const service = serviceAt(noon);
    const { booking } = await bookTomorrow(service);

    expect(
      await service.findBooking({
        reference: booking.reference,
        email: "ALEX@Example.com",
      }),
    ).toEqual({
      reference: booking.reference,
      status: "confirmed",
      request: booking.request,
      guestName: "Alex Doe",
      canChange: true,
      seating: booking.seating,
    });
  });

  it("gives the same error for a wrong email or a wrong reference", async () => {
    const service = serviceAt(noon);
    const { lookup } = await bookTomorrow(service);

    for (const attempt of [
      { ...lookup, email: "someone@example.com" },
      {
        ...lookup,
        reference: lookup.reference === "222222" ? "333333" : "222222",
      },
    ]) {
      await expect(service.findBooking(attempt)).rejects.toThrow(
        BookingNotFoundError,
      );
    }
  });

  it("stops changes once the booking has started", async () => {
    let clock = noon;
    const service = createMockBookingService({
      now: () => clock,
      delayMs: 0,
    });
    const { lookup, booking } = await bookTomorrow(service);
    const [hours, minutes] = booking.request.time.split(":").map(Number);
    clock = new Date(2026, 10, 26, hours, minutes);

    expect((await service.findBooking(lookup)).canChange).toBe(false);
    await expect(service.cancelBooking(lookup)).rejects.toThrow(
      BOOKING_STARTED_MESSAGE,
    );
  });

  it("moves a booking to another time and frees the old one", async () => {
    const service = serviceAt(noon);
    const { lookup, slots } = await bookTomorrow(service);

    const moved = await service.changeBooking(lookup, {
      date: slots[1].date,
      time: slots[1].time,
      partySize: 4,
    });

    expect(moved.request).toEqual({ ...slots[1], partySize: 4 });
    await expect(service.holdTable(slots[0])).resolves.toBeDefined();
    await expect(service.holdTable(slots[1])).rejects.toThrow(
      SlotUnavailableError,
    );
  });

  it("counts the booking's own slot as free when changing", async () => {
    const service = serviceAt(noon);
    const { lookup, slots } = await bookTomorrow(service);

    const open = await service.getTimesForChange(lookup, {
      date: tomorrowForTwo.date,
      partySize: 3,
    });
    expect(times(open)).toContain(slots[0].time);
    await expect(
      service.changeBooking(lookup, {
        date: slots[0].date,
        time: slots[0].time,
        partySize: 3,
      }),
    ).resolves.toMatchObject({ request: { partySize: 3 } });
  });

  it("refuses to move a booking to a slot someone else has", async () => {
    const service = serviceAt(noon);
    const { lookup, slots } = await bookTomorrow(service);
    await service.holdTable(slots[1]);

    await expect(
      service.changeBooking(lookup, {
        date: slots[1].date,
        time: slots[1].time,
        partySize: 2,
      }),
    ).rejects.toThrow(SlotUnavailableError);
  });

  it("cancels a booking, frees its slot and allows no further changes", async () => {
    const service = serviceAt(noon);
    const { lookup, slots } = await bookTomorrow(service);

    const cancelled = await service.cancelBooking(lookup);

    expect(cancelled).toMatchObject({ status: "cancelled", canChange: false });
    expect(await service.findBooking(lookup)).toMatchObject({
      status: "cancelled",
    });
    await expect(service.holdTable(slots[0])).resolves.toBeDefined();
    await expect(service.cancelBooking(lookup)).rejects.toThrow(
      BookingClosedError,
    );
    await expect(
      service.getTimesForChange(lookup, tomorrowForTwo),
    ).rejects.toThrow(BOOKING_CANCELLED_MESSAGE);
  });
});

describe("mock listBookingsForEmail", () => {
  const guest = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "",
  };

  it("lists one email's bookings in any case, upcoming first", async () => {
    const service = serviceAt(noon);
    const slots = (await service.getAvailability(tomorrowForTwo)).map(
      (slot) => ({ ...tomorrowForTwo, time: slot.time }),
    );
    const book = async (n: number, email = guest.email) =>
      service.confirmBooking((await service.holdTable(slots[n])).id, {
        ...guest,
        email,
      });
    const first = await book(0);
    const second = await book(1);
    const someoneElse = await book(2, "someone@example.com");
    await service.cancelBooking({
      reference: first.reference,
      email: guest.email,
    });

    const listed = await service.listBookingsForEmail("ALEX@example.com");

    expect(listed).toEqual([
      expect.objectContaining({
        reference: second.reference,
        status: "confirmed",
        canChange: true,
      }),
      expect.objectContaining({
        reference: first.reference,
        status: "cancelled",
        canChange: false,
      }),
    ]);
    expect(
      await service.listBookingsForEmail("someone@example.com"),
    ).toMatchObject([{ reference: someoneElse.reference }]);
    expect(await service.listBookingsForEmail("nobody@example.com")).toEqual(
      [],
    );
  });
});

describe("mock getBookingTimeline", () => {
  const guest = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "",
  };

  it("records booking, moving and cancelling, oldest first, as the guest's", async () => {
    let clock = noon;
    const service = createMockBookingService({ now: () => clock, delayMs: 0 });
    const [first, second] = (await service.getAvailability(tomorrowForTwo)).map(
      (slot) => slot.time,
    );
    const hold = await service.holdTable({ ...tomorrowForTwo, time: first });
    const booking = await service.confirmBooking(hold.id, guest);
    const lookup = { reference: booking.reference, email: "ALEX@example.com" };
    clock = new Date(2026, 10, 25, 12, 5);
    await service.changeBooking(lookup, {
      date: tomorrowForTwo.date,
      time: second,
      partySize: 3,
    });
    clock = new Date(2026, 10, 25, 12, 10);
    await service.cancelBooking(lookup);

    expect(await service.getBookingTimeline(lookup)).toEqual([
      { kind: "confirmed", by: "guest", at: noon.toISOString() },
      {
        kind: "changed",
        by: "guest",
        at: new Date(2026, 10, 25, 12, 5).toISOString(),
        from: { date: "2026-11-26", time: first, partySize: 2 },
        to: { date: "2026-11-26", time: second, partySize: 3 },
      },
      {
        kind: "cancelled",
        by: "guest",
        at: new Date(2026, 10, 25, 12, 10).toISOString(),
      },
    ]);
  });

  it("answers a wrong email as it does for an unknown booking", async () => {
    const service = serviceAt(noon);
    const [slot] = await service.getAvailability(tomorrowForTwo);
    const hold = await service.holdTable({ ...tomorrowForTwo, ...slot });
    const booking = await service.confirmBooking(hold.id, guest);

    await expect(
      service.getBookingTimeline({
        reference: booking.reference,
        email: "someone@example.com",
      }),
    ).rejects.toThrow(BookingNotFoundError);
  });

  it("returns a copy, so callers can't rewrite the history", async () => {
    const service = serviceAt(noon);
    const [slot] = await service.getAvailability(tomorrowForTwo);
    const hold = await service.holdTable({ ...tomorrowForTwo, ...slot });
    const booking = await service.confirmBooking(hold.id, guest);
    const lookup = { reference: booking.reference, email: guest.email };

    (await service.getBookingTimeline(lookup)).pop();

    expect(await service.getBookingTimeline(lookup)).toHaveLength(1);
  });
});

describe("mock getGuestStats", () => {
  const guest = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "",
  };

  /** Books the first `count` open times, at a location and date, for `email`. */
  async function bookTimes(
    service: ReturnType<typeof serviceAt>,
    request: AvailabilityRequest,
    count: number,
    email = guest.email,
  ) {
    const slots = await service.getAvailability(request);
    const booked = [];
    for (const slot of slots.slice(0, count)) {
      const hold = await service.holdTable({ ...request, time: slot.time });
      booked.push(await service.confirmBooking(hold.id, { ...guest, email }));
    }
    return booked;
  }

  it("counts one email's bookings, in any case, and no one else's", async () => {
    const service = serviceAt(noon);
    const [first] = await bookTimes(service, tomorrowForTwo, 2);
    await bookTimes(service, { ...tomorrowForTwo, locationId: "riverside" }, 1);
    await bookTimes(
      service,
      { ...tomorrowForTwo, locationId: "riverside", date: "2026-11-27" },
      3,
      "someone@example.com",
    );

    expect(await service.getGuestStats("ALEX@example.com")).toEqual({
      upcoming: 3,
      visits: 0,
      favouriteLocation: tomorrowForTwo.locationId,
    });

    // Cancelled bookings aren't coming up, and don't make a favourite.
    await service.cancelBooking({
      reference: first.reference,
      email: guest.email,
    });
    expect(await service.getGuestStats(guest.email)).toEqual({
      upcoming: 2,
      visits: 0,
      favouriteLocation: null,
    });
    expect(await service.getGuestStats("nobody@example.com")).toEqual({
      upcoming: 0,
      visits: 0,
      favouriteLocation: null,
    });
  });

  it("stops counting a booking as upcoming once it has started", async () => {
    let clock = noon;
    const service = createMockBookingService({ now: () => clock, delayMs: 0 });
    const [booking] = await bookTimes(service, tomorrowForTwo, 1);
    expect((await service.getGuestStats(guest.email)).upcoming).toBe(1);

    const [hours, minutes] = booking.request.time.split(":").map(Number);
    clock = new Date(2026, 10, 26, hours, minutes);

    expect((await service.getGuestStats(guest.email)).upcoming).toBe(0);
  });

  it("breaks a tie for favourite with the latest day booked", async () => {
    const service = serviceAt(noon);
    await bookTimes(service, { ...tomorrowForTwo, date: "2026-11-27" }, 2);
    await bookTimes(
      service,
      { ...tomorrowForTwo, locationId: "riverside", date: "2026-11-28" },
      2,
    );

    expect((await service.getGuestStats(guest.email)).favouriteLocation).toBe(
      "riverside",
    );
  });
});
