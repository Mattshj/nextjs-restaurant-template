import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  BOOKING_CANCELLED_MESSAGE,
  BOOKING_NOT_FOUND_MESSAGE,
  BOOKING_STARTED_MESSAGE,
  BookingClosedError,
  BookingRequestError,
  HoldExpiredError,
  HoldLimitError,
  MAX_LIVE_HOLDS_PER_CLIENT,
  SERVICE_TIMES,
  SlotUnavailableError,
} from "@/lib/booking";
import type { HoldRequest, LocationId } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { createDatabaseBookingService } from "./bookings";
import { bookings, diningTables, emailOutbox, locations } from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

// Tuesday 1 December 2026, noon in Toronto (17:00 UTC).
const NOON = new Date("2026-12-01T17:00:00Z");
const FRIDAY = "2026-12-04";
const MONDAY = "2026-12-07";

function serviceAt(now: Date) {
  return createDatabaseBookingService(db, { now: () => now });
}

const service = serviceAt(NOON);

async function times(
  locationId: LocationId,
  partySize: number,
  date = FRIDAY,
  at = service,
) {
  const slots = await at.getAvailability({ locationId, date, partySize });
  return slots.map((slot) => slot.time);
}

async function bookTable(
  locationId: LocationId,
  seats: number,
  status: "confirmed" | "cancelled",
) {
  const [table] = await db
    .select()
    .from(diningTables)
    .where(
      and(
        eq(diningTables.locationId, locationId),
        eq(diningTables.seats, seats),
      ),
    )
    .limit(1);
  await db.insert(bookings).values({
    locationId,
    tableId: table.id,
    serviceDate: FRIDAY,
    startTime: "19:00",
    endTime: "21:00",
    partySize: seats,
    status,
    guestName: "Test Guest",
    reference: randomUUID().slice(0, 6),
    confirmedAt: NOON,
    cancelledAt: status === "cancelled" ? NOON : null,
  });
}

const largeParty: HoldRequest = {
  locationId: "old-town",
  date: FRIDAY,
  partySize: 10,
  time: "19:00",
};

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  // A fixed zone keeps "today" independent of the machine running the tests.
  await db.update(locations).set({ timezone: "America/Toronto" });
});

afterAll(async () => {
  await close();
});

beforeEach(async () => {
  await db.delete(bookings);
});

afterEach(async () => {
  await db.update(locations).set({ seatingMinutes: 120 });
});

describe("getAvailability", () => {
  it("offers every service time when the room is empty", async () => {
    expect(await times("downtown", 2)).toEqual([...SERVICE_TIMES]);
  });

  it("offers nothing at Old Town on Mondays", async () => {
    expect(await times("old-town", 2, MONDAY)).toEqual([]);
  });

  it("only offers parties of 9–12 a table at Old Town", async () => {
    expect(await times("downtown", 10)).toEqual([]);
    expect(await times("old-town", 10)).toEqual([...SERVICE_TIMES]);
  });

  it("hides start times whose seating overlaps a confirmed booking", async () => {
    // The only 12-seat table is booked 19:00–21:00; seatings last 2 hours.
    await bookTable("old-town", 12, "confirmed");

    expect(await times("old-town", 10)).toEqual(["21:00"]);
    expect(await times("old-town", 2)).toEqual([...SERVICE_TIMES]);
  });

  it("ignores cancelled bookings", async () => {
    await bookTable("old-town", 12, "cancelled");

    expect(await times("old-town", 10)).toEqual([...SERVICE_TIMES]);
  });

  it("applies same-day notice in the location's timezone", async () => {
    // 18:20 in Toronto: 30 minutes' notice rules out 18:45.
    const evening = serviceAt(new Date("2026-12-01T23:20:00Z"));

    expect(await times("downtown", 2, "2026-12-01", evening)).toEqual([
      "19:00",
      "19:30",
      "20:15",
      "21:00",
    ]);
  });

  it("treats the location's date as today, not the server's", async () => {
    // Already 1 December in UTC, still 30 November in Toronto.
    const lateNight = serviceAt(new Date("2026-12-01T04:30:00Z"));

    expect(await times("downtown", 2, "2026-11-30", lateNight)).toEqual([]);
  });

  it("drops start times whose seating can't end by midnight", async () => {
    await db
      .update(locations)
      .set({ seatingMinutes: 200 })
      .where(eq(locations.id, "downtown"));

    expect(await times("downtown", 2)).not.toContain("21:00");
    expect(await times("downtown", 2)).toContain("20:15");
  });

  it("rejects past dates and dates beyond the booking window", async () => {
    await expect(times("downtown", 2, "2026-11-30")).rejects.toThrow(
      BookingRequestError,
    );
    await expect(times("downtown", 2, "2027-02-01")).rejects.toThrow(
      BookingRequestError,
    );
  });
});

describe("holdTable", () => {
  it("holds the smallest free table that seats the party", async () => {
    const hold = await service.holdTable({
      locationId: "downtown",
      date: FRIDAY,
      partySize: 3,
      time: "19:00",
    });

    const [row] = await db
      .select({
        seats: diningTables.seats,
        status: bookings.status,
        endTime: bookings.endTime,
        holdExpiresAt: bookings.holdExpiresAt,
      })
      .from(bookings)
      .innerJoin(diningTables, eq(bookings.tableId, diningTables.id))
      .where(eq(bookings.id, hold.id));
    expect(row).toEqual({
      seats: 4,
      status: "held",
      endTime: "21:00:00",
      holdExpiresAt: new Date("2026-12-01T17:10:00Z"),
    });
    expect(hold.expiresAt).toEqual(new Date("2026-12-01T17:10:00Z"));
  });

  it("blocks the slot for other guests until the hold expires", async () => {
    await service.holdTable(largeParty);

    expect(await times("old-town", 10)).toEqual(["21:00"]);
    await expect(service.holdTable(largeParty)).rejects.toThrow(
      SlotUnavailableError,
    );

    const later = serviceAt(new Date("2026-12-01T17:11:00Z"));
    expect(await times("old-town", 10, FRIDAY, later)).toContain("19:00");
  });

  it("reuses a table once its hold has expired", async () => {
    const expired = await service.holdTable(largeParty);

    const later = serviceAt(new Date("2026-12-01T17:11:00Z"));
    const hold = await later.holdTable(largeParty);

    const rows = await db.select({ id: bookings.id }).from(bookings);
    expect(rows).toEqual([{ id: hold.id }]);
    expect(hold.id).not.toBe(expired.id);
  });

  it("gives the last table to exactly one of many simultaneous guests", async () => {
    // Old Town has one table for a party of 10.
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => service.holdTable(largeParty)),
    );

    const won = results.filter((result) => result.status === "fulfilled");
    const lost = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason] : [],
    );
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(19);
    for (const reason of lost) {
      expect(reason).toBeInstanceOf(SlotUnavailableError);
    }
    expect(await db.$count(bookings)).toBe(1);
  });

  it("spreads simultaneous guests across every free table, once each", async () => {
    // Downtown seats a party of 6 at two 6-seat tables and one 8-seat table.
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        service.holdTable({
          ...largeParty,
          locationId: "downtown",
          partySize: 6,
        }),
      ),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const rows = await db
      .select({ tableId: bookings.tableId, seats: diningTables.seats })
      .from(bookings)
      .innerJoin(diningTables, eq(bookings.tableId, diningTables.id));
    expect(new Set(rows.map((row) => row.tableId)).size).toBe(3);
    expect(rows.map((row) => row.seats).sort()).toEqual([6, 6, 8]);
  });

  describe(`per client (at most ${MAX_LIVE_HOLDS_PER_CLIENT} live holds)`, () => {
    // Downtown has 11 tables for a couple, so tables never run out here.
    const couple: HoldRequest = {
      ...largeParty,
      locationId: "downtown",
      partySize: 2,
    };
    const guest = { key: "guest-key" };

    async function holdUpToCap(at = service) {
      const holds = [];
      for (let i = 0; i < MAX_LIVE_HOLDS_PER_CLIENT; i++) {
        holds.push(await at.holdTable(couple, guest));
      }
      return holds;
    }

    it("records who holds the table", async () => {
      const mine = await service.holdTable(couple, guest);
      const anonymous = await service.holdTable(couple);

      const keys = await db
        .select({ id: bookings.id, holderKey: bookings.holderKey })
        .from(bookings);
      expect(keys).toEqual(
        expect.arrayContaining([
          { id: mine.id, holderKey: "guest-key" },
          { id: anonymous.id, holderKey: null },
        ]),
      );
    });

    it("refuses another hold at the cap, but not to other clients", async () => {
      await holdUpToCap();

      await expect(service.holdTable(couple, guest)).rejects.toThrow(
        HoldLimitError,
      );
      await expect(
        service.holdTable(couple, { key: "another-guest" }),
      ).resolves.toBeDefined();
      await expect(service.holdTable(couple)).resolves.toBeDefined();
    });

    it("counts only live holds: released and expired ones free a place", async () => {
      const [first] = await holdUpToCap();

      await service.releaseHold(first.id);
      await expect(service.holdTable(couple, guest)).resolves.toBeDefined();

      const later = serviceAt(new Date("2026-12-01T17:10:00Z"));
      await expect(holdUpToCap(later)).resolves.toHaveLength(
        MAX_LIVE_HOLDS_PER_CLIENT,
      );
    });

    it("lets no more than the cap through when one client sends a burst", async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, () => service.holdTable(couple, guest)),
      );

      const won = results.filter((result) => result.status === "fulfilled");
      expect(won).toHaveLength(MAX_LIVE_HOLDS_PER_CLIENT);
      for (const result of results) {
        if (result.status === "rejected") {
          expect(result.reason).toBeInstanceOf(HoldLimitError);
        }
      }
      expect(await db.$count(bookings, eq(bookings.holderKey, guest.key))).toBe(
        MAX_LIVE_HOLDS_PER_CLIENT,
      );
    });
  });

  it("refuses a time the location doesn't offer that day", async () => {
    await expect(
      service.holdTable({ ...largeParty, time: "19:15" }),
    ).rejects.toThrow(SlotUnavailableError);
    await expect(
      service.holdTable({ ...largeParty, date: MONDAY }),
    ).rejects.toThrow(SlotUnavailableError);
  });

  it("refuses a same-day time inside the notice period", async () => {
    const evening = serviceAt(new Date("2026-12-01T23:20:00Z"));

    await expect(
      evening.holdTable({
        locationId: "downtown",
        date: "2026-12-01",
        partySize: 2,
        time: "18:45",
      }),
    ).rejects.toThrow(SlotUnavailableError);
  });

  it("rejects a malformed time", async () => {
    await expect(
      service.holdTable({ ...largeParty, time: "7pm" }),
    ).rejects.toThrow(BookingRequestError);
  });
});

describe("releaseHold", () => {
  it("frees the table straight away", async () => {
    const hold = await service.holdTable(largeParty);

    await service.releaseHold(hold.id);

    expect(await times("old-town", 10)).toContain("19:00");
  });

  it("ignores unknown ids, malformed ids and confirmed bookings", async () => {
    await bookTable("old-town", 12, "confirmed");
    const [booking] = await db.select({ id: bookings.id }).from(bookings);

    await service.releaseHold(randomUUID());
    await service.releaseHold("hold-1");
    await service.releaseHold(booking.id);

    expect(await db.$count(bookings)).toBe(1);
  });
});

describe("confirmBooking", () => {
  const guest = {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "",
  };

  it("turns a live hold into a confirmed booking with the guest's details", async () => {
    const hold = await service.holdTable(largeParty, { key: "guest-key" });

    const booking = await service.confirmBooking(hold.id, {
      ...guest,
      notes: "A birthday",
    });

    expect(booking).toEqual({
      id: hold.id,
      reference: expect.stringMatching(/^[2-9A-HJ-NP-Z]{6}$/),
      request: largeParty,
      guestName: "Alex Doe",
      // The seeded seating length, and the timezone set in beforeAll.
      seating: { endTime: "21:00", timeZone: "America/Toronto" },
    });
    const [row] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, hold.id));
    expect(row).toMatchObject({
      status: "confirmed",
      reference: booking.reference,
      guestName: "Alex Doe",
      guestEmail: "alex@example.com",
      guestPhone: "416 555 0199",
      notes: "A birthday",
      confirmedAt: NOON,
      holdExpiresAt: null,
      // The client key only served the hold limits.
      holderKey: null,
    });
  });

  it("queues the confirmation email with the booking", async () => {
    const hold = await service.holdTable(largeParty);
    const booking = await service.confirmBooking(hold.id, guest);

    expect(await db.select().from(emailOutbox)).toEqual([
      expect.objectContaining({
        kind: "booking_confirmed",
        bookingId: hold.id,
        recipient: "alex@example.com",
        status: "pending",
        attempts: 0,
        details: {
          reference: booking.reference,
          guestName: "Alex Doe",
          locationId: "old-town",
          date: FRIDAY,
          time: "19:00",
          partySize: 10,
        },
      }),
    ]);
  });

  it("queues no email when the hold can't be confirmed", async () => {
    const hold = await service.holdTable(largeParty);
    const later = serviceAt(new Date(NOON.getTime() + 11 * 60_000));

    await expect(later.confirmBooking(hold.id, guest)).rejects.toThrow(
      HoldExpiredError,
    );
    expect(await db.$count(emailOutbox)).toBe(0);
  });

  it("keeps the table taken after the hold would have expired", async () => {
    const hold = await service.holdTable(largeParty);
    await service.confirmBooking(hold.id, guest);

    const later = serviceAt(new Date("2026-12-01T17:30:00Z"));

    expect(await times("old-town", 10, FRIDAY, later)).toEqual(["21:00"]);
    await expect(later.holdTable(largeParty)).rejects.toThrow(
      SlotUnavailableError,
    );
  });

  it("refuses a hold that expired, was released or was already confirmed", async () => {
    const expired = await service.holdTable(largeParty);
    const later = serviceAt(new Date("2026-12-01T17:10:00Z"));
    await expect(later.confirmBooking(expired.id, guest)).rejects.toThrow(
      HoldExpiredError,
    );

    const released = await later.holdTable(largeParty);
    await later.releaseHold(released.id);
    await expect(later.confirmBooking(released.id, guest)).rejects.toThrow(
      HoldExpiredError,
    );

    const confirmed = await later.holdTable(largeParty);
    await later.confirmBooking(confirmed.id, guest);
    await expect(later.confirmBooking(confirmed.id, guest)).rejects.toThrow(
      HoldExpiredError,
    );
  });

  it("refuses unknown and malformed ids", async () => {
    for (const id of [randomUUID(), "hold-1"]) {
      await expect(service.confirmBooking(id, guest)).rejects.toThrow(
        HoldExpiredError,
      );
    }
  });

  it("confirms a hold only once when the guest double-submits", async () => {
    const hold = await service.holdTable(largeParty);

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => service.confirmBooking(hold.id, guest)),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.$count(bookings, eq(bookings.status, "confirmed"))).toBe(1);
  });

  it("can't be undone by releasing the old hold id", async () => {
    const hold = await service.holdTable(largeParty);
    await service.confirmBooking(hold.id, guest);

    await service.releaseHold(hold.id);

    expect(await db.$count(bookings, eq(bookings.status, "confirmed"))).toBe(1);
  });
});

describe("managing a booking", () => {
  const guest = {
    name: "Alex Doe",
    email: "Alex@Example.com",
    phone: "416 555 0199",
    notes: "",
  };

  /** Holds and confirms `request`; returns the guest's lookup for it. */
  async function book(request: HoldRequest, at = service) {
    const hold = await at.holdTable(request);
    const booking = await at.confirmBooking(hold.id, guest);
    return {
      id: hold.id,
      lookup: { reference: booking.reference, email: guest.email },
    };
  }

  // Friday 19:00 in Toronto is midnight UTC.
  const FRIDAY_START = new Date("2026-12-05T00:00:00Z");
  const smallParty: HoldRequest = {
    locationId: "old-town",
    date: FRIDAY,
    partySize: 2,
    time: "19:00",
  };

  describe("findBooking", () => {
    it("finds a booking by reference and email in any case", async () => {
      const { lookup } = await book(largeParty);

      expect(
        await service.findBooking({ ...lookup, email: "alex@EXAMPLE.com" }),
      ).toEqual({
        reference: lookup.reference,
        status: "confirmed",
        request: largeParty,
        guestName: "Alex Doe",
        canChange: true,
        seating: { endTime: "21:00", timeZone: "America/Toronto" },
      });
    });

    it("gives the same error for a wrong email or a wrong reference", async () => {
      const { lookup } = await book(largeParty);
      const otherReference =
        lookup.reference === "222222" ? "333333" : "222222";

      for (const attempt of [
        { ...lookup, email: "someone@example.com" },
        { ...lookup, reference: otherReference },
      ]) {
        await expect(service.findBooking(attempt)).rejects.toThrow(
          BOOKING_NOT_FOUND_MESSAGE,
        );
      }
    });

    it("decides whether it has started in the location's timezone", async () => {
      const { lookup } = await book(largeParty);

      // 23:59 UTC is still 18:59 in Toronto, a minute before the booking.
      const justBefore = serviceAt(new Date("2026-12-04T23:59:00Z"));
      expect((await justBefore.findBooking(lookup)).canChange).toBe(true);

      const started = serviceAt(FRIDAY_START);
      expect((await started.findBooking(lookup)).canChange).toBe(false);
      await expect(
        started.changeBooking(lookup, { ...largeParty, time: "21:00" }),
      ).rejects.toThrow(BOOKING_STARTED_MESSAGE);
      await expect(started.cancelBooking(lookup)).rejects.toThrow(
        BookingClosedError,
      );
    });

    it("closes once a host has marked the guest seated or a no-show", async () => {
      for (const arrival of ["seated", "no_show"] as const) {
        const { id, lookup } = await book(largeParty);
        await db
          .update(bookings)
          .set({ arrival, arrivalMarkedAt: NOON })
          .where(eq(bookings.id, id));

        expect((await service.findBooking(lookup)).canChange).toBe(false);
        await expect(
          service.changeBooking(lookup, { ...largeParty, time: "21:00" }),
        ).rejects.toThrow(BOOKING_STARTED_MESSAGE);
        await expect(service.cancelBooking(lookup)).rejects.toThrow(
          BookingClosedError,
        );
        await db.delete(bookings);
      }
    });
  });

  it("offers a no-show's table to other guests again", async () => {
    const { id } = await book(largeParty);
    expect(await times("old-town", 10)).toEqual(["21:00"]);

    await db
      .update(bookings)
      .set({ arrival: "no_show", arrivalMarkedAt: NOON })
      .where(eq(bookings.id, id));

    expect(await times("old-town", 10)).toEqual([...SERVICE_TIMES]);
  });

  describe("getTimesForChange", () => {
    it("counts the booking's own seating as free", async () => {
      const { lookup } = await book(largeParty);

      // Others see only 21:00 on the one 12-seat table; its guest sees all.
      expect(await times("old-town", 10)).toEqual(["21:00"]);
      const open = await service.getTimesForChange(lookup, {
        date: FRIDAY,
        partySize: 10,
      });
      expect(open.map((slot) => slot.time)).toEqual([...SERVICE_TIMES]);
    });

    it("applies the booking rules to the search", async () => {
      const { lookup } = await book(largeParty);

      await expect(
        service.getTimesForChange(lookup, {
          date: "2026-11-01",
          partySize: 10,
        }),
      ).rejects.toThrow(BookingRequestError);
    });
  });

  describe("emails", () => {
    const sentEmails = () =>
      db
        .select({
          kind: emailOutbox.kind,
          recipient: emailOutbox.recipient,
          details: emailOutbox.details,
        })
        .from(emailOutbox)
        .orderBy(emailOutbox.createdAt);

    it("tells the guest the new details when a booking changes", async () => {
      const { lookup } = await book(largeParty);
      await service.changeBooking(lookup, {
        date: FRIDAY,
        time: "21:00",
        partySize: 9,
      });

      const [, changed] = await sentEmails();
      expect(changed).toEqual({
        kind: "booking_changed",
        // As the guest gave it, whatever case they look it up in.
        recipient: guest.email,
        details: expect.objectContaining({ time: "21:00", partySize: 9 }),
      });
    });

    it("confirms a cancellation", async () => {
      const { lookup } = await book(largeParty);
      await service.cancelBooking(lookup);

      const [, cancelled] = await sentEmails();
      expect(cancelled).toEqual({
        kind: "booking_cancelled",
        recipient: guest.email,
        details: expect.objectContaining({ time: "19:00", partySize: 10 }),
      });
    });

    it("queues nothing for a change that fails", async () => {
      const { lookup } = await book(largeParty);
      await service.cancelBooking(lookup);
      const queued = await db.$count(emailOutbox);

      await expect(
        service.changeBooking(lookup, { ...largeParty, time: "21:00" }),
      ).rejects.toThrow(BookingClosedError);
      await expect(service.cancelBooking(lookup)).rejects.toThrow(
        BookingClosedError,
      );
      expect(await db.$count(emailOutbox)).toBe(queued);
    });
  });

  describe("changeBooking", () => {
    it("moves a booking onto its own old seating", async () => {
      const { id, lookup } = await book(largeParty);

      // 19:30–21:30 overlaps 19:00–21:00 on the only table that fits.
      const moved = await service.changeBooking(lookup, {
        date: FRIDAY,
        time: "19:30",
        partySize: 12,
      });

      expect(moved).toMatchObject({
        status: "confirmed",
        request: { ...largeParty, time: "19:30", partySize: 12 },
      });
      const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
      expect(row).toMatchObject({
        startTime: "19:30:00",
        endTime: "21:30:00",
        partySize: 12,
        status: "confirmed",
      });
      expect(await db.$count(bookings)).toBe(1);
    });

    it("moves a booking to another table when the party grows", async () => {
      const { id, lookup } = await book(smallParty);

      await service.changeBooking(lookup, { ...smallParty, partySize: 10 });

      const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
      const [table] = await db
        .select()
        .from(diningTables)
        .where(eq(diningTables.id, row.tableId));
      expect(table.seats).toBe(12);
    });

    it("refuses a time when every table that fits is taken", async () => {
      await book(largeParty);
      const { lookup } = await book(smallParty);

      await expect(
        service.changeBooking(lookup, { ...smallParty, partySize: 10 }),
      ).rejects.toThrow(SlotUnavailableError);
    });

    it("gives the last table to exactly one of two guests moving at once", async () => {
      const first = await book(smallParty);
      const second = await book({ ...smallParty, time: "21:00" });

      const results = await Promise.allSettled(
        [first, second].map(({ lookup }) =>
          service.changeBooking(lookup, {
            date: FRIDAY,
            time: "17:30",
            partySize: 10,
          }),
        ),
      );

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected");
      expect(rejected?.reason).toBeInstanceOf(SlotUnavailableError);
    });
  });

  describe("cancelBooking", () => {
    it("cancels the booking, records when, and frees the table", async () => {
      const { id, lookup } = await book(largeParty);

      const cancelled = await service.cancelBooking(lookup);

      expect(cancelled).toMatchObject({
        status: "cancelled",
        canChange: false,
      });
      const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
      expect(row).toMatchObject({ status: "cancelled", cancelledAt: NOON });
      expect(await times("old-town", 10)).toEqual([...SERVICE_TIMES]);
      // Still found, so the guest can see what happened to it.
      expect(await service.findBooking(lookup)).toMatchObject({
        status: "cancelled",
      });
    });

    it("refuses to change or cancel it again", async () => {
      const { lookup } = await book(largeParty);
      await service.cancelBooking(lookup);

      await expect(service.cancelBooking(lookup)).rejects.toThrow(
        BOOKING_CANCELLED_MESSAGE,
      );
      await expect(
        service.changeBooking(lookup, { ...largeParty, time: "21:00" }),
      ).rejects.toThrow(BookingClosedError);
    });
  });

  describe("listBookingsForEmail", () => {
    const at = (time: string, locationId: LocationId = "old-town") => ({
      locationId,
      date: FRIDAY,
      partySize: 2,
      time,
    });

    it("lists a guest's bookings, upcoming soonest first, then past and cancelled latest first", async () => {
      const early = await book(at("17:30"));
      const late = await book(at("21:00"));
      const soon = await book(at("19:00"));
      const cancelled = await book(at("20:15", "riverside"));
      await service.cancelBooking(cancelled.lookup);

      // Friday 18:30 in Toronto: 17:30 has started, 19:00 hasn't.
      const listed = await serviceAt(
        new Date("2026-12-04T23:30:00Z"),
      ).listBookingsForEmail(guest.email);

      expect(
        listed.map((booking) => [
          booking.reference,
          booking.status,
          booking.canChange,
        ]),
      ).toEqual([
        [soon.lookup.reference, "confirmed", true],
        [late.lookup.reference, "confirmed", true],
        [cancelled.lookup.reference, "cancelled", false],
        [early.lookup.reference, "confirmed", false],
      ]);
      expect(listed[0]).toEqual({
        reference: soon.lookup.reference,
        status: "confirmed",
        request: at("19:00"),
        guestName: "Alex Doe",
        canChange: true,
        seating: { endTime: "21:00", timeZone: "America/Toronto" },
      });
    });

    it("matches the email in any case", async () => {
      const { lookup } = await book(largeParty);

      for (const email of ["alex@example.com", "ALEX@EXAMPLE.COM"]) {
        expect(
          (await service.listBookingsForEmail(email)).map(
            (booking) => booking.reference,
          ),
        ).toEqual([lookup.reference]);
      }
    });

    it("never lists another email's bookings, or holds", async () => {
      await book(largeParty);
      // A live hold has no guest yet, so it's nobody's booking.
      await service.holdTable(at("19:00"));
      const other = await service.confirmBooking(
        (await service.holdTable(at("21:00"))).id,
        { ...guest, email: "someone@example.com" },
      );

      const listed = await service.listBookingsForEmail(guest.email);
      expect(listed).toHaveLength(1);
      expect(listed.map((booking) => booking.reference)).not.toContain(
        other.reference,
      );
      expect(
        await service.listBookingsForEmail("someone@example.com"),
      ).toMatchObject([{ reference: other.reference }]);
    });

    it("lists nothing for an email without bookings", async () => {
      await book(largeParty);

      expect(await service.listBookingsForEmail("nobody@example.com")).toEqual(
        [],
      );
    });
  });
});
