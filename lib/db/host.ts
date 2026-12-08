import { and, asc, eq, inArray } from "drizzle-orm";

import { zonedNow } from "@/lib/booking";
import type { DayBooking, LocationId } from "@/lib/types";

import type { Database } from "./client";
import { bookings, diningTables, locations } from "./schema";

/*
 * Queries behind the host dashboard. They return guests' contact details,
 * so only the staff data access layer (lib/host.ts) calls them, after
 * checking who is signed in.
 */

/**
 * Every confirmed or cancelled booking at a location on a date, by start
 * time then table. Holds are left out: they aren't bookings yet.
 */
export async function listDayBookings(
  db: Database,
  { locationId, date }: { locationId: LocationId; date: string },
): Promise<DayBooking[]> {
  const rows = await db
    .select({
      id: bookings.id,
      reference: bookings.reference,
      status: bookings.status,
      time: bookings.startTime,
      endTime: bookings.endTime,
      partySize: bookings.partySize,
      table: diningTables.label,
      guestName: bookings.guestName,
      guestPhone: bookings.guestPhone,
      notes: bookings.notes,
    })
    .from(bookings)
    .innerJoin(diningTables, eq(diningTables.id, bookings.tableId))
    .where(
      and(
        eq(bookings.locationId, locationId),
        eq(bookings.serviceDate, date),
        inArray(bookings.status, ["confirmed", "cancelled"]),
      ),
    )
    .orderBy(asc(bookings.startTime), asc(diningTables.label));

  return rows.map((row) => ({
    id: row.id,
    // Set for every confirmed booking (bookings_confirmed_details); a
    // cancelled one keeps those it had when it was confirmed.
    reference: row.reference ?? "",
    status: row.status === "cancelled" ? "cancelled" : "confirmed",
    time: row.time.slice(0, 5),
    endTime: row.endTime.slice(0, 5),
    partySize: row.partySize,
    table: row.table,
    guestName: row.guestName ?? "",
    guestPhone: row.guestPhone ?? "",
    notes: row.notes ?? "",
  }));
}

/**
 * Today's date at a location, in its own timezone, as `YYYY-MM-DD`.
 *
 * @throws if the location doesn't exist.
 */
export async function localToday(
  db: Database,
  locationId: LocationId,
  now: Date = new Date(),
): Promise<string> {
  const [location] = await db
    .select({ timezone: locations.timezone })
    .from(locations)
    .where(eq(locations.id, locationId));
  if (!location) throw new Error(`Unknown location "${locationId}".`);
  return zonedNow(now, location.timezone).date;
}
