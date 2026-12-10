import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { BookingNotFoundError } from "@/lib/booking";
import { HostActionError } from "@/lib/host/rules";
import type { BookingLookup } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { createDatabaseBookingService } from "./bookings";
import { violates } from "./errors";
import { addWalkIn, markArrival } from "./host";
import {
  bookingEvents,
  bookings,
  emailOutbox,
  locations,
  staff,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

const CHECK_VIOLATION = "23514";

// Tuesday 1 December 2026, noon in Toronto (17:00 UTC).
const NOON = new Date("2026-12-01T17:00:00Z");
const minutesAfterNoon = (minutes: number) =>
  new Date(NOON.getTime() + minutes * 60_000);
const FRIDAY = "2026-12-04";
const SATURDAY = "2026-12-05";
// Friday 4 December, 19:30 in Toronto: the bookings' day, at the venue.
const FRIDAY_EVENING = new Date("2026-12-05T00:30:00Z");

const alex = {
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "416 555 0199",
  notes: "",
};

const serviceAt = (now: Date) =>
  createDatabaseBookingService(db, { now: () => now });

/** Books Downtown on `date` at its first open time; returns the lookup. */
async function book(
  date = FRIDAY,
  at = NOON,
  email = alex.email,
): Promise<BookingLookup & { id: string; time: string }> {
  const service = serviceAt(at);
  const [slot] = await service.getAvailability({
    locationId: "downtown",
    date,
    partySize: 2,
  });
  const hold = await service.holdTable({
    locationId: "downtown",
    date,
    partySize: 2,
    time: slot.time,
  });
  const booking = await service.confirmBooking(hold.id, { ...alex, email });
  return {
    id: booking.id,
    reference: booking.reference,
    email,
    time: slot.time,
  };
}

/** A booking's events as stored, in the order they were made. */
function eventsOf(bookingId: string) {
  return db
    .select()
    .from(bookingEvents)
    .where(eq(bookingEvents.bookingId, bookingId))
    .orderBy(asc(bookingEvents.id));
}

/** The host making marks in these tests. */
let staffId: string;

beforeEach(async () => {
  await truncateAll(db);
  await seed(db);
  await db
    .update(locations)
    .set({ timezone: "America/Toronto" })
    .where(eq(locations.id, "downtown"));
  [{ id: staffId }] = await db
    .insert(staff)
    .values({ name: "Sam Host", email: "sam@example.com" })
    .returning({ id: staff.id });
});

afterAll(async () => {
  await close();
});

describe("booking_events constraints", () => {
  let bookingId: string;
  beforeEach(async () => {
    ({ id: bookingId } = await book());
  });

  const insert = (values: Partial<typeof bookingEvents.$inferInsert>) =>
    db.insert(bookingEvents).values({
      bookingId,
      kind: "confirmed",
      actor: "guest",
      ...values,
    });

  it("names a member of staff only on staff events", async () => {
    await expect(insert({ actor: "guest", staffId })).rejects.toSatisfy(
      (error) => violates(error, CHECK_VIOLATION, "booking_events_staff_actor"),
    );
    await insert({ actor: "staff", staffId });
    // A staff event outlives the account that made it.
    await insert({ actor: "staff", staffId: null });
  });

  it.each(["seated", "no_show", "arrival_undone", "walk_in"] as const)(
    "leaves %s events to staff",
    async (kind) => {
      await expect(
        insert({ kind, actor: "guest", details: { undid: "seated" } }),
      ).rejects.toSatisfy((error) =>
        violates(error, CHECK_VIOLATION, "booking_events_staff_kinds"),
      );
    },
  );

  it.each([
    ["no details", {}],
    ["no 'to'", { from: { date: FRIDAY, time: "19:00", partySize: 2 } }],
    [
      "a 'to' without a party size",
      {
        from: { date: FRIDAY, time: "19:00", partySize: 2 },
        to: { date: FRIDAY, time: "20:00" },
      },
    ],
    ["a 'from' that isn't an object", { from: "Friday", to: "Saturday" }],
  ])("refuses a change with %s", async (_, details) => {
    await expect(
      insert({
        kind: "changed",
        details: details as typeof bookingEvents.$inferInsert.details,
      }),
    ).rejects.toSatisfy((error) =>
      violates(error, CHECK_VIOLATION, "booking_events_changed_details"),
    );
  });

  it("accepts a change with where it moved from and to", async () => {
    await insert({
      kind: "changed",
      details: {
        from: { date: FRIDAY, time: "19:00", partySize: 2 },
        to: { date: SATURDAY, time: "20:00", partySize: 4 },
      },
    });
  });

  it("goes with its booking", async () => {
    await db.delete(bookings).where(eq(bookings.id, bookingId));

    expect(await db.$count(bookingEvents)).toBe(0);
  });
});

describe("guests' changes record one event each, in the same transaction", () => {
  it("confirming records 'confirmed', by the guest, at the service's time", async () => {
    const { id } = await book();

    expect(await eventsOf(id)).toMatchObject([
      {
        kind: "confirmed",
        actor: "guest",
        staffId: null,
        details: {},
        createdAt: NOON,
      },
    ]);
  });

  it("changing records 'changed', with where it moved from and to", async () => {
    const lookup = await book();
    const [, later] = (
      await serviceAt(NOON).getAvailability({
        locationId: "downtown",
        date: SATURDAY,
        partySize: 4,
      })
    ).map((slot) => slot.time);

    await serviceAt(minutesAfterNoon(5)).changeBooking(lookup, {
      date: SATURDAY,
      time: later,
      partySize: 4,
    });

    expect(await eventsOf(lookup.id)).toMatchObject([
      { kind: "confirmed" },
      {
        kind: "changed",
        actor: "guest",
        staffId: null,
        createdAt: minutesAfterNoon(5),
        details: {
          from: { date: FRIDAY, time: lookup.time, partySize: 2 },
          to: { date: SATURDAY, time: later, partySize: 4 },
        },
      },
    ]);
  });

  it("cancelling records 'cancelled'", async () => {
    const lookup = await book();

    await serviceAt(minutesAfterNoon(10)).cancelBooking(lookup);

    expect(await eventsOf(lookup.id)).toMatchObject([
      { kind: "confirmed" },
      {
        kind: "cancelled",
        actor: "guest",
        createdAt: minutesAfterNoon(10),
      },
    ]);
  });

  it("a change that's refused records nothing", async () => {
    const lookup = await book();

    await expect(
      serviceAt(NOON).changeBooking(lookup, {
        date: FRIDAY,
        // Not a time the restaurant offers.
        time: "03:00",
        partySize: 2,
      }),
    ).rejects.toThrow();

    expect(await eventsOf(lookup.id)).toMatchObject([{ kind: "confirmed" }]);
  });

  it("a change whose event can't be written isn't made, nor emailed", async () => {
    const lookup = await book();
    const [, later] = (
      await serviceAt(NOON).getAvailability({
        locationId: "downtown",
        date: SATURDAY,
        partySize: 2,
      })
    ).map((slot) => slot.time);
    // Make every new event fail, as a full disk or a bug would.
    await db.execute(sql`
      create function refuse_booking_events() returns trigger
      language plpgsql as $$ begin raise exception 'no events'; end $$`);
    await db.execute(sql`
      create trigger refuse_booking_events before insert on booking_events
      for each row execute function refuse_booking_events()`);
    try {
      // Drizzle wraps the driver's error, which it keeps as the cause.
      await expect(
        serviceAt(NOON).changeBooking(lookup, {
          date: SATURDAY,
          time: later,
          partySize: 2,
        }),
      ).rejects.toMatchObject({ cause: { message: "no events" } });
    } finally {
      await db.execute(
        sql`drop trigger refuse_booking_events on booking_events`,
      );
      await db.execute(sql`drop function refuse_booking_events()`);
    }

    const [row] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, lookup.id));
    expect(row).toMatchObject({ serviceDate: FRIDAY, status: "confirmed" });
    const emails = await db
      .select({ kind: emailOutbox.kind })
      .from(emailOutbox)
      .where(eq(emailOutbox.bookingId, lookup.id));
    expect(emails).toEqual([{ kind: "booking_confirmed" }]);
    expect(await eventsOf(lookup.id)).toHaveLength(1);
  });
});

describe("hosts' marks record one event each, naming the host", () => {
  async function mark(bookingId: string, arrival: "seated" | "no_show" | null) {
    await markArrival(db, {
      bookingId,
      arrival,
      staffId,
      now: FRIDAY_EVENING,
    });
  }

  it("seating, then undoing it", async () => {
    const { id } = await book();

    await mark(id, "seated");
    await mark(id, null);

    expect(await eventsOf(id)).toMatchObject([
      { kind: "confirmed", actor: "guest" },
      {
        kind: "seated",
        actor: "staff",
        staffId,
        details: {},
        createdAt: FRIDAY_EVENING,
      },
      {
        kind: "arrival_undone",
        actor: "staff",
        staffId,
        details: { undid: "seated" },
      },
    ]);
  });

  it("a no-show", async () => {
    const { id } = await book();

    await mark(id, "no_show");

    expect((await eventsOf(id)).at(-1)).toMatchObject({
      kind: "no_show",
      actor: "staff",
      staffId,
    });
  });

  it("a mark that's refused records nothing", async () => {
    // Saturday's booking can't be marked on Friday.
    const { id } = await book(SATURDAY);

    await expect(mark(id, "seated")).rejects.toThrow(HostActionError);

    expect(await eventsOf(id)).toHaveLength(1);
  });

  it("seating a walk-in records 'walk_in', and nothing else", async () => {
    const walkIn = await addWalkIn(db, {
      locationId: "downtown",
      partySize: 2,
      guestName: "",
      staffId,
      now: FRIDAY_EVENING,
    });

    expect(await eventsOf(walkIn.id)).toMatchObject([
      {
        kind: "walk_in",
        actor: "staff",
        staffId,
        createdAt: FRIDAY_EVENING,
      },
    ]);
  });

  it("keeps a mark when its host's account is removed, forgetting who", async () => {
    const { id } = await book();
    await mark(id, "seated");

    await db.delete(staff).where(eq(staff.id, staffId));

    expect((await eventsOf(id)).at(-1)).toMatchObject({
      kind: "seated",
      actor: "staff",
      staffId: null,
    });
  });
});

describe("getBookingTimeline", () => {
  it("lists a booking's events oldest first, as its guest sees them", async () => {
    const lookup = await book();
    const [, later] = (
      await serviceAt(NOON).getAvailability({
        locationId: "downtown",
        date: FRIDAY,
        partySize: 2,
      })
    ).map((slot) => slot.time);
    await serviceAt(minutesAfterNoon(5)).changeBooking(lookup, {
      date: FRIDAY,
      time: later,
      partySize: 2,
    });
    await markArrival(db, {
      bookingId: lookup.id,
      arrival: "seated",
      staffId,
      now: FRIDAY_EVENING,
    });

    const timeline = await serviceAt(NOON).getBookingTimeline({
      reference: lookup.reference,
      email: "ALEX@example.com",
    });

    // Exactly these fields: no staff id or name reaches the guest.
    expect(timeline).toEqual([
      { kind: "confirmed", by: "guest", at: NOON.toISOString() },
      {
        kind: "changed",
        by: "guest",
        at: minutesAfterNoon(5).toISOString(),
        from: { date: FRIDAY, time: lookup.time, partySize: 2 },
        to: { date: FRIDAY, time: later, partySize: 2 },
      },
      { kind: "seated", by: "restaurant", at: FRIDAY_EVENING.toISOString() },
    ]);
  });

  it("keeps the order of events made in the same instant", async () => {
    const lookup = await book();
    const [, later] = (
      await serviceAt(NOON).getAvailability({
        locationId: "downtown",
        date: FRIDAY,
        partySize: 2,
      })
    ).map((slot) => slot.time);
    await serviceAt(NOON).changeBooking(lookup, {
      date: FRIDAY,
      time: later,
      partySize: 2,
    });
    await serviceAt(NOON).cancelBooking(lookup);

    const timeline = await serviceAt(NOON).getBookingTimeline(lookup);

    expect(timeline.map((event) => event.kind)).toEqual([
      "confirmed",
      "changed",
      "cancelled",
    ]);
  });

  it("answers a wrong email as it does for an unknown booking", async () => {
    const lookup = await book();
    await book(FRIDAY, NOON, "someone@example.com");

    await expect(
      serviceAt(NOON).getBookingTimeline({
        reference: lookup.reference,
        email: "someone@example.com",
      }),
    ).rejects.toThrow(BookingNotFoundError);
    await expect(
      serviceAt(NOON).getBookingTimeline({
        reference: "ZZZZZZ",
        email: alex.email,
      }),
    ).rejects.toThrow(BookingNotFoundError);
  });
});
