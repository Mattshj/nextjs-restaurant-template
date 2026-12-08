import "server-only";

import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listDayBookings, localToday } from "@/lib/db/host";
import type { DayBooking, LocationId } from "@/lib/types";

import { parseDayParams, type DayParams } from "./day";

/** One location's bookings for one day, as the host dashboard shows them. */
export type DaySheet = {
  locationId: LocationId;
  /** The day shown, `YYYY-MM-DD`. */
  date: string;
  /** Today at the location, in its timezone. */
  today: string;
  bookings: DayBooking[];
};

/**
 * The day sheet for the dashboard's URL parameters. Part of the staff data
 * access layer: it checks the session itself before reading any guest's
 * details, whoever calls it.
 */
export async function getDaySheet(params: DayParams): Promise<DaySheet> {
  await requireStaff();
  const { locationId, date } = parseDayParams(params);
  const db = getDb();
  const today = await localToday(db, locationId);
  const day = date ?? today;
  return {
    locationId,
    date: day,
    today,
    bookings: await listDayBookings(db, { locationId, date: day }),
  };
}
