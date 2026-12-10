import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { LocationId } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { createDatabaseBookingService } from "./bookings";
import { addWalkIn, markArrival } from "./host";
import { getLocationInsights } from "./insights";
import { locations, staff } from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

/*
 * One fixed dataset at Downtown, in Toronto, around the night the clocks
 * go back: 2:00 am on Sunday 1 November 2026, from EDT (UTC−4) to EST
 * (UTC−5). Times below are the instants each thing happened.
 *
 * | Booking | Seating (local)   | Party | Confirmed           | Lead          | What happened   |
 * | B       | Fri 30 Oct 19:00  | 4     | Thu 29 Oct 13:00 EDT | 30 h         | no-show         |
 * | A       | Sun 1 Nov 19:00   | 2     | Sat 31 Oct 12:00 EDT | 32 h (not 31) | seated          |
 * | W       | Sun 1 Nov 20:00   | 3     | (walk-in)           | none          | seated          |
 * | C       | Mon 2 Nov 18:00   | 6     | Sun 25 Oct 12:00 EDT | 199 h        | seated          |
 * | D       | Mon 2 Nov 19:00   | 2     | Sat 31 Oct 12:00 EDT | 56 h         | cancelled       |
 *
 * And, never counted: a booking on Tuesday 3 November (after the range),
 * one at Riverside in the range, and a live hold.
 */
const FROM = "2026-10-30";
const TO = "2026-11-02";

const guest = {
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "416 555 0199",
  notes: "",
};

let staffId: string;

async function book(
  confirmedAt: string,
  request: { date: string; time: string; partySize: number },
  locationId: LocationId = "downtown",
) {
  const service = createDatabaseBookingService(db, {
    now: () => new Date(confirmedAt),
  });
  const hold = await service.holdTable({ locationId, ...request });
  return service.confirmBooking(hold.id, guest);
}

const mark = (bookingId: string, arrival: "seated" | "no_show", now: string) =>
  markArrival(db, { bookingId, arrival, staffId, now: new Date(now) });

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  await db.update(locations).set({ timezone: "America/Toronto" });
  [{ id: staffId }] = await db
    .insert(staff)
    .values({ name: "Sam Host", email: "host@example.com" })
    .returning({ id: staff.id });

  const b = await book("2026-10-29T17:00:00Z", {
    date: "2026-10-30",
    time: "19:00",
    partySize: 4,
  });
  const a = await book("2026-10-31T16:00:00Z", {
    date: "2026-11-01",
    time: "19:00",
    partySize: 2,
  });
  const c = await book("2026-10-25T16:00:00Z", {
    date: "2026-11-02",
    time: "18:00",
    partySize: 6,
  });
  const d = await book("2026-10-31T16:00:00Z", {
    date: "2026-11-02",
    time: "19:00",
    partySize: 2,
  });
  await createDatabaseBookingService(db, {
    now: () => new Date("2026-11-01T16:00:00Z"),
  }).cancelBooking({ reference: d.reference, email: guest.email });

  // Outside the range, or another location's: never counted.
  await book("2026-10-31T16:00:00Z", {
    date: "2026-11-03",
    time: "19:00",
    partySize: 2,
  });
  await book(
    "2026-10-31T16:00:00Z",
    { date: "2026-11-01", time: "19:00", partySize: 2 },
    "riverside",
  );
  await createDatabaseBookingService(db, {
    now: () => new Date("2026-10-31T16:00:00Z"),
  }).holdTable({
    locationId: "downtown",
    date: "2026-11-01",
    time: "21:00",
    partySize: 2,
  });

  // 8:30 pm EDT on Friday 30 October.
  await mark(b.id, "no_show", "2026-10-31T00:30:00Z");
  // 7:30 pm EST on Sunday 1 November.
  await mark(a.id, "seated", "2026-11-02T00:30:00Z");
  // 6:30 pm EST on Monday 2 November.
  await mark(c.id, "seated", "2026-11-02T23:30:00Z");
  // 8:00 pm EST on Sunday 1 November.
  await addWalkIn(db, {
    locationId: "downtown",
    partySize: 3,
    guestName: "Walk-in",
    staffId,
    now: new Date("2026-11-02T01:00:00Z"),
  });
});

afterAll(async () => {
  await close();
});

describe("getLocationInsights", () => {
  it("counts covers, bookings, walk-ins and their outcomes", async () => {
    const insights = await getLocationInsights(db, {
      locationId: "downtown",
      from: FROM,
      to: TO,
    });

    expect(insights).toMatchObject({
      // A, W and C were seated: 2 + 3 + 6.
      covers: 11,
      // A, B, C and D were made online; D was cancelled.
      made: 4,
      bookings: 3,
      walkIns: 1,
      seated: 2,
      noShows: 1,
      cancelled: 1,
    });
  });

  it("works out the rates from those counts", async () => {
    const insights = await getLocationInsights(db, {
      locationId: "downtown",
      from: FROM,
      to: TO,
    });

    // B out of A, B and C: the walk-in can't be a no-show.
    expect(insights.noShowRate).toBeCloseTo(1 / 3);
    // D out of A, B, C and D.
    expect(insights.cancellationRate).toBeCloseTo(1 / 4);
  });

  it("measures lead time to each seating's start in the location's timezone", async () => {
    const insights = await getLocationInsights(db, {
      locationId: "downtown",
      from: FROM,
      to: TO,
    });

    // Leads of 30, 32, 56 and 199 hours (the walk-in has none): the median
    // is halfway between 32 and 56 hours. A's is 32 hours because the
    // clocks went back in between; read in EDT it would be 31.
    expect(insights.medianLeadMinutes).toBe(44 * 60);

    const onlyA = await getLocationInsights(db, {
      locationId: "downtown",
      from: "2026-11-01",
      to: "2026-11-01",
    });
    expect(onlyA.medianLeadMinutes).toBe(32 * 60);
  });

  it("gives covers for every day in the range, by the location's calendar", async () => {
    const insights = await getLocationInsights(db, {
      locationId: "downtown",
      from: FROM,
      to: TO,
    });

    expect(insights.coversByDay).toEqual([
      // B was a no-show.
      { date: "2026-10-30", covers: 0 },
      { date: "2026-10-31", covers: 0 },
      // A and the walk-in, on the 25-hour day.
      { date: "2026-11-01", covers: 5 },
      { date: "2026-11-02", covers: 6 },
    ]);
  });

  it("counts parties by weekday and start hour, leaving out the cancelled one", async () => {
    const insights = await getLocationInsights(db, {
      locationId: "downtown",
      from: FROM,
      to: TO,
    });

    expect(insights.partiesByWeekday).toEqual([
      { weekday: 1, parties: 1 },
      { weekday: 2, parties: 0 },
      { weekday: 3, parties: 0 },
      { weekday: 4, parties: 0 },
      { weekday: 5, parties: 1 },
      { weekday: 6, parties: 0 },
      { weekday: 7, parties: 2 },
    ]);
    expect(insights.partiesByHour).toEqual([
      { hour: 18, parties: 1 },
      { hour: 19, parties: 2 },
      { hour: 20, parties: 1 },
    ]);
  });

  it("has no rates, rather than dividing by zero, for a range with nothing in it", async () => {
    const insights = await getLocationInsights(db, {
      locationId: "downtown",
      from: "2026-10-26",
      to: "2026-10-27",
    });

    expect(insights).toEqual({
      covers: 0,
      made: 0,
      bookings: 0,
      walkIns: 0,
      seated: 0,
      noShows: 0,
      cancelled: 0,
      noShowRate: null,
      cancellationRate: null,
      medianLeadMinutes: null,
      coversByDay: [
        { date: "2026-10-26", covers: 0 },
        { date: "2026-10-27", covers: 0 },
      ],
      partiesByWeekday: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
        weekday,
        parties: 0,
      })),
      partiesByHour: [],
    });
  });

  it("only counts the location asked for", async () => {
    const riverside = await getLocationInsights(db, {
      locationId: "riverside",
      from: FROM,
      to: TO,
    });

    expect(riverside).toMatchObject({ made: 1, bookings: 1, covers: 0 });
  });
});
