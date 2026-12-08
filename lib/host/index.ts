import "server-only";

import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  addWalkIn,
  listDayBookings,
  localClock,
  markArrival,
  type SeatedWalkIn,
} from "@/lib/db/host";
import type { DayBooking, LocationId } from "@/lib/types";

import { parseDayParams, type DayParams } from "./day";
import type { ArrivalMark } from "./rules";

/** One location's bookings for one day, as the host dashboard shows them. */
export type DaySheet = {
  locationId: LocationId;
  /** The day shown, `YYYY-MM-DD`. */
  date: string;
  /** Today at the location, in its timezone. */
  today: string;
  /** The time at the location when the sheet was read, `HH:mm`. */
  now: string;
  bookings: DayBooking[];
};

/*
 * The staff data access layer for the host dashboard. Each function checks
 * the session itself before it reads or changes anything, whoever calls it.
 */

/** The day sheet for the dashboard's URL parameters. */
export async function getDaySheet(params: DayParams): Promise<DaySheet> {
  await requireStaff();
  const { locationId, date } = parseDayParams(params);
  const db = getDb();
  const clock = await localClock(db, locationId);
  const day = date ?? clock.date;
  return {
    locationId,
    date: day,
    today: clock.date,
    now: clock.time,
    bookings: await listDayBookings(db, { locationId, date: day }),
  };
}

/**
 * Marks one of today's bookings seated or a no-show, or undoes the mark.
 *
 * @throws {HostActionError} if it can't be done (see `markArrival`).
 */
export async function setArrival(input: {
  bookingId: string;
  arrival: ArrivalMark;
}): Promise<void> {
  const member = await requireStaff();
  await markArrival(getDb(), { ...input, staffId: member.id });
}

/**
 * Seats a walk-in at the smallest free table that fits.
 *
 * @throws {HostActionError} if it can't be done (see `addWalkIn`).
 */
export async function seatWalkIn(input: {
  locationId: LocationId;
  partySize: number;
  guestName: string;
}): Promise<SeatedWalkIn> {
  const member = await requireStaff();
  return addWalkIn(getDb(), { ...input, staffId: member.id });
}
