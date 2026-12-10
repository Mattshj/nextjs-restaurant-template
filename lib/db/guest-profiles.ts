import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { GUEST_PROFILE_BOOKINGS } from "@/lib/crm/rules";
import type { GuestProfile, LocationId } from "@/lib/types";

import { listStaffTimelines } from "./booking-events";
import type { Database } from "./client";
import { listGuestNotes, listGuestTags } from "./guest-notes";
import { bookings, guestProfiles, guests, locations } from "./schema";

/**
 * A guest's profile for staff: who they are (from their latest booking),
 * counts over every booking made with their email, and their latest
 * bookings with each one's history. Bookings are found by
 * `lower(guest_email)`, on the same index as a guest account's.
 *
 * Six queries: the profile, then its counts, latest bookings, tags and
 * notes together, then every listed booking's history at once.
 *
 * @param id - a profile id, already checked to be a UUID.
 * @param now - for "upcoming", which is each location's own clock, and
 *   for which notes can still be deleted.
 * @param viewerId - the staff member reading it, who can delete their own
 *   recent notes; `null` for none.
 * @returns `null` if there is no such profile.
 */
export async function findGuestProfile(
  db: Database,
  id: string,
  {
    now = new Date(),
    limit = GUEST_PROFILE_BOOKINGS,
    viewerId = null,
  }: { now?: Date; limit?: number; viewerId?: string | null } = {},
): Promise<GuestProfile | null> {
  const [profile] = await db
    .select({
      id: guestProfiles.id,
      email: guestProfiles.email,
      createdAt: guestProfiles.createdAt,
      hasAccount: sql<boolean>`exists (select 1 from ${guests} where ${guests.email} = ${guestProfiles.email} and ${guests.emailVerified})`,
    })
    .from(guestProfiles)
    .where(eq(guestProfiles.id, id));
  if (!profile) return null;

  const theirs = and(
    sql`lower(${bookings.guestEmail}) = ${profile.email}`,
    inArray(bookings.status, ["confirmed", "cancelled"]),
  );
  const kept = sql`${bookings.status} = 'confirmed'`;
  const localNow = sql`date_trunc('minute', ${now.toISOString()}::timestamptz at time zone ${locations.timezone})`;

  const [[summary], rows, tags, notes] = await Promise.all([
    db
      .select({
        bookings: sql`count(*)`.mapWith(Number),
        upcoming:
          sql`count(*) filter (where ${kept} and ${bookings.arrival} is null and ${bookings.serviceDate} + ${bookings.startTime} > ${localNow})`.mapWith(
            Number,
          ),
        visits:
          sql`count(*) filter (where ${bookings.arrival} = 'seated')`.mapWith(
            Number,
          ),
        noShows:
          sql`count(*) filter (where ${bookings.arrival} = 'no_show')`.mapWith(
            Number,
          ),
        cancellations:
          sql`count(*) filter (where ${bookings.status} = 'cancelled')`.mapWith(
            Number,
          ),
        averagePartySize: sql<
          string | null
        >`round(avg(${bookings.partySize}) filter (where ${kept}), 1)`,
        // The most frequent; of equally frequent ones, the first by id.
        favouriteLocation: sql<
          string | null
        >`mode() within group (order by ${bookings.locationId}) filter (where ${kept})`,
        firstVisit: sql<
          string | null
        >`(min(${bookings.serviceDate}) filter (where ${bookings.arrival} = 'seated'))::text`,
        lastVisit: sql<
          string | null
        >`(max(${bookings.serviceDate}) filter (where ${bookings.arrival} = 'seated'))::text`,
        // The latest booking's name, and the latest phone they gave.
        name: sql<
          string | null
        >`(array_agg(${bookings.guestName} order by ${bookings.confirmedAt} desc nulls last, ${bookings.createdAt} desc))[1]`,
        phone: sql<
          string | null
        >`(array_agg(${bookings.guestPhone} order by ${bookings.confirmedAt} desc nulls last, ${bookings.createdAt} desc) filter (where coalesce(${bookings.guestPhone}, '') <> ''))[1]`,
      })
      .from(bookings)
      .innerJoin(locations, eq(locations.id, bookings.locationId))
      .where(theirs),
    db
      .select({
        id: bookings.id,
        reference: bookings.reference,
        locationId: bookings.locationId,
        timeZone: locations.timezone,
        date: bookings.serviceDate,
        time: bookings.startTime,
        partySize: bookings.partySize,
        status: bookings.status,
        arrival: bookings.arrival,
        guestName: bookings.guestName,
        notes: bookings.notes,
      })
      .from(bookings)
      .innerJoin(locations, eq(locations.id, bookings.locationId))
      .where(theirs)
      .orderBy(
        desc(bookings.serviceDate),
        desc(bookings.startTime),
        desc(bookings.id),
      )
      .limit(limit),
    listGuestTags(db, profile.id),
    listGuestNotes(db, profile.id, { viewerId, now }),
  ]);

  const timelines = await listStaffTimelines(
    db,
    rows.map((row) => row.id),
  );

  return {
    id: profile.id,
    email: profile.email,
    name: summary.name ?? "",
    phone: summary.phone ?? "",
    hasAccount: profile.hasAccount,
    since: profile.createdAt.toISOString(),
    tags,
    notes,
    stats: {
      bookings: summary.bookings,
      upcoming: summary.upcoming,
      visits: summary.visits,
      noShows: summary.noShows,
      cancellations: summary.cancellations,
      averagePartySize:
        summary.averagePartySize === null
          ? null
          : Number(summary.averagePartySize),
      favouriteLocation: summary.favouriteLocation as LocationId | null,
      firstVisit: summary.firstVisit,
      lastVisit: summary.lastVisit,
    },
    bookings: rows.map((row) => ({
      id: row.id,
      // Set for every confirmed booking, and kept when it's cancelled.
      reference: row.reference ?? "",
      locationId: row.locationId as LocationId,
      timeZone: row.timeZone,
      date: row.date,
      time: row.time.slice(0, 5),
      partySize: row.partySize,
      status: row.status === "cancelled" ? "cancelled" : "confirmed",
      arrival: row.arrival,
      guestName: row.guestName ?? "",
      notes: row.notes ?? "",
      timeline: timelines.get(row.id) ?? [],
    })),
  };
}
