import { and, between, eq, inArray, sql } from "drizzle-orm";

import type { InsightsRange } from "@/lib/host/range";

import type { Database } from "./client";
import { bookings, locations } from "./schema";

/** A location's numbers for a range of service days. */
export type LocationInsights = {
  /** Guests seated: the party sizes of seated bookings and walk-ins. */
  covers: number;
  /** Online bookings made for the range, including cancelled ones. */
  made: number;
  /** Online bookings that weren't cancelled. */
  bookings: number;
  /** Walk-ins seated (a removed walk-in isn't counted). */
  walkIns: number;
  /** Online bookings marked seated, and marked a no-show. */
  seated: number;
  noShows: number;
  /** Online bookings cancelled. */
  cancelled: number;
  /**
   * No-shows out of the online bookings marked either way, 0–1; `null`
   * when none were marked. Walk-ins can't be no-shows, so they're left
   * out rather than diluting the rate.
   */
  noShowRate: number | null;
  /** Cancelled out of the online bookings made, 0–1; `null` with none. */
  cancellationRate: number | null;
  /**
   * The median time between confirming an online booking and its start,
   * in minutes; `null` with none. Walk-ins have no lead time.
   */
  medianLeadMinutes: number | null;
  /** Every day in the range, oldest first, with its covers (often 0). */
  coversByDay: { date: string; covers: number }[];
  /** Parties (bookings not cancelled, and walk-ins) by ISO weekday, Monday (1) first; all seven. */
  partiesByWeekday: { weekday: number; parties: number }[];
  /** Parties by the hour they start, from the earliest hour to the latest; empty with none. */
  partiesByHour: { hour: number; parties: number }[];
};

/**
 * A location's covers, no-shows, cancellations, lead time and busy times
 * for a range of service days. Every day and hour is the location's own:
 * `service_date` and `start_time` are stored as local wall-clock values,
 * and a seating's start becomes an instant only for the lead time, in
 * the location's timezone, so a clock change in between is counted right.
 *
 * Three grouped queries: the totals, covers per day, and parties by
 * weekday and hour. Holds are never counted.
 *
 * Callers check the role first (`getInsights` in lib/host calls
 * `requireManager()`).
 */
export async function getLocationInsights(
  db: Database,
  { locationId, from, to }: InsightsRange,
): Promise<LocationInsights> {
  const inRange = and(
    eq(bookings.locationId, locationId),
    between(bookings.serviceDate, from, to),
    inArray(bookings.status, ["confirmed", "cancelled"]),
  );
  const online = sql`${bookings.source} = 'online'`;
  const count = (where: ReturnType<typeof sql>) =>
    sql<number>`count(*) filter (where ${where})`.mapWith(Number);
  const covers = sql<number>`coalesce(sum(${bookings.partySize}) filter (where ${bookings.arrival} = 'seated'), 0)`;
  // The seating's start as an instant, in the location's timezone. The
  // brackets matter: AT TIME ZONE binds tighter than +.
  const leadSeconds = sql`extract(epoch from ((${bookings.serviceDate} + ${bookings.startTime}) at time zone ${locations.timezone}) - ${bookings.confirmedAt})`;

  const [totals] = await db
    .select({
      covers: covers.mapWith(Number),
      made: count(online),
      bookings: count(sql`${online} and ${bookings.status} = 'confirmed'`),
      walkIns: count(
        sql`${bookings.source} = 'walk_in' and ${bookings.status} = 'confirmed'`,
      ),
      seated: count(sql`${online} and ${bookings.arrival} = 'seated'`),
      noShows: count(sql`${online} and ${bookings.arrival} = 'no_show'`),
      cancelled: count(sql`${online} and ${bookings.status} = 'cancelled'`),
      medianLeadSeconds: sql<
        number | null
      >`percentile_cont(0.5) within group (order by ${leadSeconds}) filter (where ${online})`.mapWith(
        Number,
      ),
    })
    .from(bookings)
    .innerJoin(locations, eq(locations.id, bookings.locationId))
    .where(inRange);

  const days = await db
    .select({ date: bookings.serviceDate, covers: covers.mapWith(Number) })
    .from(bookings)
    .where(inRange)
    .groupBy(bookings.serviceDate);

  const weekday = sql<number>`extract(isodow from ${bookings.serviceDate})::int`;
  const hour = sql<number>`extract(hour from ${bookings.startTime})::int`;
  const slots = await db
    .select({
      weekday: weekday.mapWith(Number),
      hour: hour.mapWith(Number),
      parties: sql<number>`count(*)`.mapWith(Number),
    })
    .from(bookings)
    .where(and(inRange, eq(bookings.status, "confirmed")))
    .groupBy(weekday, hour);

  const marked = totals.seated + totals.noShows;
  const coversOn = new Map(days.map((day) => [day.date, day.covers]));
  const hours = slots.map((slot) => slot.hour);

  return {
    covers: totals.covers,
    made: totals.made,
    bookings: totals.bookings,
    walkIns: totals.walkIns,
    seated: totals.seated,
    noShows: totals.noShows,
    cancelled: totals.cancelled,
    noShowRate: marked > 0 ? totals.noShows / marked : null,
    cancellationRate: totals.made > 0 ? totals.cancelled / totals.made : null,
    medianLeadMinutes:
      totals.medianLeadSeconds === null
        ? null
        : Math.round(totals.medianLeadSeconds / 60),
    coversByDay: daysBetween(from, to).map((date) => ({
      date,
      covers: coversOn.get(date) ?? 0,
    })),
    partiesByWeekday: [1, 2, 3, 4, 5, 6, 7].map((day) => ({
      weekday: day,
      parties: sum(slots.filter((slot) => slot.weekday === day)),
    })),
    partiesByHour:
      hours.length === 0
        ? []
        : range(Math.min(...hours), Math.max(...hours)).map((h) => ({
            hour: h,
            parties: sum(slots.filter((slot) => slot.hour === h)),
          })),
  };
}

function sum(slots: { parties: number }[]): number {
  return slots.reduce((total, slot) => total + slot.parties, 0);
}

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Every `YYYY-MM-DD` from `from` to `to`, inclusive, in calendar order. */
function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  // UTC noon steps a whole day at a time, whatever the machine's zone.
  for (
    let day = new Date(`${from}T12:00:00Z`);
    day <= new Date(`${to}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    days.push(day.toISOString().slice(0, 10));
  }
  return days;
}
