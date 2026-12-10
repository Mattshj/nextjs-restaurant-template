import { and, asc, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  GUEST_NAME_MAX,
  PARTY_SIZE_MAX,
  PARTY_SIZE_MIN,
  SlotUnavailableError,
  generateReference,
  minutesOfDay,
  minutesToTime,
  zonedNow,
} from "@/lib/booking";
import {
  BOOKING_CHANGED_MESSAGE,
  HostActionError,
  NOT_DUE_MESSAGE,
  NOT_TODAY_MESSAGE,
  TABLE_GIVEN_AWAY_MESSAGE,
  TOO_LATE_FOR_WALK_IN_MESSAGE,
  WALK_IN_DEFAULT_NAME,
  WALK_IN_MIN_MINUTES,
  noTableMessage,
  type ArrivalMark,
} from "@/lib/host/rules";
import type { DayBooking, DayGuest, LocationId } from "@/lib/types";

import { recordBookingEvent } from "./booking-events";
import type { Database } from "./client";
import {
  bookings,
  diningTables,
  guestProfiles,
  guestProfileTags,
  locations,
  staff,
} from "./schema";
import {
  LAST_MINUTE,
  REFERENCE_ATTEMPTS,
  clearExpiredHolds,
  fitsParty,
  isOverlapConflict,
  isReferenceTaken,
  lockTable,
  onFirstFreeTable,
  overlappingBookings,
} from "./seating";

/*
 * Queries behind the host dashboard. They return guests' contact details,
 * so only the staff data access layer (lib/host.ts) calls them, after
 * checking who is signed in.
 */

/**
 * Every confirmed or cancelled booking at a location on a date, by start
 * time then table. Holds are left out: they aren't bookings yet.
 *
 * Each booking made with an email brings its guest's profile: their tags,
 * and how many times they came and didn't come before this booking (by
 * day and time, at any location), so a host sees "3rd visit" or "2 past
 * no-shows" at a glance. One query: the profile is a join on its unique
 * email, the history a lateral aggregate over the guest's other bookings
 * (on the `lower(guest_email)` index), and the tags a subquery, so the
 * sheet never makes a query per row.
 */
export async function listDayBookings(
  db: Database,
  { locationId, date }: { locationId: LocationId; date: string },
): Promise<DayBooking[]> {
  const earlier = alias(bookings, "earlier");
  const history = db
    .select({
      visits:
        sql<number>`(count(*) filter (where ${earlier.arrival} = 'seated'))::int`.as(
          "visits",
        ),
      noShows:
        sql<number>`(count(*) filter (where ${earlier.arrival} = 'no_show'))::int`.as(
          "no_shows",
        ),
    })
    .from(earlier)
    .where(
      and(
        sql`lower(${earlier.guestEmail}) = ${guestProfiles.email}`,
        sql`(${earlier.serviceDate}, ${earlier.startTime}) < (${bookings.serviceDate}, ${bookings.startTime})`,
      ),
    )
    .as("history");

  const rows = await db
    .select({
      id: bookings.id,
      reference: bookings.reference,
      status: bookings.status,
      arrival: bookings.arrival,
      source: bookings.source,
      markedBy: staff.name,
      time: bookings.startTime,
      endTime: bookings.endTime,
      partySize: bookings.partySize,
      table: diningTables.label,
      guestName: bookings.guestName,
      guestPhone: bookings.guestPhone,
      notes: bookings.notes,
      guestProfileId: guestProfiles.id,
      // text[]: the driver parses it, where an array of an enum it can't.
      tags: sql<
        string[]
      >`coalesce((select array_agg(${guestProfileTags.tag}::text order by ${guestProfileTags.tag}) from ${guestProfileTags} where ${guestProfileTags.profileId} = ${guestProfiles.id}), '{}')`,
      visitsBefore: history.visits,
      noShowsBefore: history.noShows,
    })
    .from(bookings)
    .innerJoin(diningTables, eq(diningTables.id, bookings.tableId))
    // On guest_profiles_email_unique; the trigger keeps one for each email.
    .leftJoin(
      guestProfiles,
      eq(guestProfiles.email, sql`lower(${bookings.guestEmail})`),
    )
    .leftJoinLateral(history, sql`true`)
    .leftJoin(staff, eq(staff.id, bookings.arrivalMarkedBy))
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
    arrival: row.arrival,
    markedBy: row.markedBy,
    source: row.source,
    time: row.time.slice(0, 5),
    endTime: row.endTime.slice(0, 5),
    partySize: row.partySize,
    table: row.table,
    guestName: row.guestName ?? "",
    guestPhone: row.guestPhone ?? "",
    notes: row.notes ?? "",
    guestProfileId: row.guestProfileId,
    guest: row.guestProfileId
      ? {
          tags: row.tags as DayGuest["tags"],
          visitsBefore: row.visitsBefore ?? 0,
          noShowsBefore: row.noShowsBefore ?? 0,
        }
      : null,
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
  return (await localClock(db, locationId, now)).date;
}

/**
 * The date (`YYYY-MM-DD`) and time (`HH:mm`) at a location now, in its
 * own timezone.
 *
 * @throws if the location doesn't exist.
 */
export async function localClock(
  db: Database,
  locationId: LocationId,
  now: Date = new Date(),
): Promise<{ date: string; time: string }> {
  const [location] = await db
    .select({ timezone: locations.timezone })
    .from(locations)
    .where(eq(locations.id, locationId));
  if (!location) throw new Error(`Unknown location "${locationId}".`);
  const local = zonedNow(now, location.timezone);
  return { date: local.date, time: minutesToTime(local.minutes) };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Marks today's confirmed booking as seated or a no-show, or undoes the
 * mark (`null`). Undoing a walk-in removes it, since it was never booked.
 *
 * - Only today's bookings, in the location's timezone, can be marked.
 * - A no-show only once the booking's time has passed. A no-show frees its
 *   table (`bookings_no_overlap`), so undoing one fails if the table has
 *   been given to someone else since.
 * - The update only applies if the booking is still as the host saw it,
 *   so two hosts marking at once can't overwrite each other.
 * - Each mark, or undo, is recorded in the booking's history with who
 *   made it, in the same transaction.
 *
 * @throws {HostActionError} saying why, if it can't be done.
 */
export async function markArrival(
  db: Database,
  {
    bookingId,
    arrival,
    staffId,
    now = new Date(),
  }: {
    bookingId: string;
    arrival: ArrivalMark;
    /** Who is marking it. */
    staffId: string;
    now?: Date;
  },
): Promise<void> {
  if (!UUID_PATTERN.test(bookingId)) {
    throw new HostActionError(BOOKING_CHANGED_MESSAGE);
  }
  const [row] = await db
    .select({
      status: bookings.status,
      arrival: bookings.arrival,
      tableId: bookings.tableId,
      source: bookings.source,
      date: bookings.serviceDate,
      time: bookings.startTime,
      timezone: locations.timezone,
    })
    .from(bookings)
    .innerJoin(locations, eq(locations.id, bookings.locationId))
    .where(eq(bookings.id, bookingId));
  if (!row || row.status !== "confirmed") {
    throw new HostActionError(BOOKING_CHANGED_MESSAGE);
  }

  const local = zonedNow(now, row.timezone);
  if (row.date !== local.date) throw new HostActionError(NOT_TODAY_MESSAGE);
  if (arrival === null ? row.arrival === null : row.arrival !== null) {
    throw new HostActionError(BOOKING_CHANGED_MESSAGE);
  }
  if (arrival === "no_show" && minutesOfDay(row.time) > local.minutes) {
    throw new HostActionError(NOT_DUE_MESSAGE);
  }

  const removeWalkIn = arrival === null && row.source === "walk_in";
  // Undoing a no-show puts the booking back in `bookings_no_overlap`.
  const rejoinsTable = row.arrival === "no_show";
  try {
    const updated = await db.transaction(async (tx) => {
      if (rejoinsTable) await lockTable(tx, row.tableId);
      const rows = await tx
        .update(bookings)
        .set(
          removeWalkIn
            ? {
                status: "cancelled",
                cancelledAt: now,
                arrival: null,
                arrivalMarkedAt: null,
                arrivalMarkedBy: null,
              }
            : {
                arrival,
                arrivalMarkedAt: arrival ? now : null,
                arrivalMarkedBy: arrival ? staffId : null,
              },
        )
        .where(
          and(
            eq(bookings.id, bookingId),
            eq(bookings.status, "confirmed"),
            row.arrival === null
              ? isNull(bookings.arrival)
              : eq(bookings.arrival, row.arrival),
          ),
        )
        .returning({ id: bookings.id });
      if (rows.length > 0) {
        const by = { bookingId, at: now, actor: "staff", staffId } as const;
        await recordBookingEvent(
          tx,
          arrival === null
            ? // Checked above: there was a mark to undo.
              {
                ...by,
                kind: "arrival_undone",
                details: { undid: row.arrival! },
              }
            : { ...by, kind: arrival, details: {} },
        );
      }
      return rows;
    });
    if (updated.length === 0) {
      throw new HostActionError(BOOKING_CHANGED_MESSAGE);
    }
  } catch (error) {
    if (isOverlapConflict(error)) {
      throw new HostActionError(TABLE_GIVEN_AWAY_MESSAGE);
    }
    throw error;
  }
}

/** A walk-in a host has just seated. */
export type SeatedWalkIn = { id: string; table: string; endTime: string };

/**
 * Seats a party that walked in, at the smallest free table that fits,
 * from now until the end of a normal seating (or until midnight, if that
 * comes first). It's recorded as a confirmed, seated booking from the
 * `walk_in` source, so it blocks its table like any other and the same
 * constraint referees a race with an online booking. Its history starts
 * with a `walk_in` event naming the host.
 *
 * @throws {HostActionError} if the details are invalid, it's too late in
 *   the day, or no table is free.
 */
export async function addWalkIn(
  db: Database,
  {
    locationId,
    partySize,
    guestName,
    staffId,
    now = new Date(),
  }: {
    locationId: LocationId;
    partySize: number;
    guestName: string;
    /** Who is seating them. */
    staffId: string;
    now?: Date;
  },
): Promise<SeatedWalkIn> {
  if (
    !Number.isInteger(partySize) ||
    partySize < PARTY_SIZE_MIN ||
    partySize > PARTY_SIZE_MAX
  ) {
    throw new HostActionError(
      `Party size must be ${PARTY_SIZE_MIN}–${PARTY_SIZE_MAX}.`,
    );
  }
  const name = guestName.trim() || WALK_IN_DEFAULT_NAME;
  if (name.length > GUEST_NAME_MAX) {
    throw new HostActionError(
      `Use ${GUEST_NAME_MAX} characters or fewer for the name.`,
    );
  }

  const [location] = await db
    .select({
      timezone: locations.timezone,
      seatingMinutes: locations.seatingMinutes,
    })
    .from(locations)
    .where(eq(locations.id, locationId));
  if (!location) throw new Error(`Unknown location "${locationId}".`);

  const local = zonedNow(now, location.timezone);
  const start = local.minutes;
  const end = Math.min(start + location.seatingMinutes, LAST_MINUTE);
  if (end - start < WALK_IN_MIN_MINUTES) {
    throw new HostActionError(TOO_LATE_FOR_WALK_IN_MESSAGE);
  }
  const seating = { date: local.date, time: minutesToTime(start) };
  const endTime = minutesToTime(end);

  const tables = await db
    .select({ id: diningTables.id, label: diningTables.label })
    .from(diningTables)
    .where(
      and(
        fitsParty({ locationId, partySize }),
        notExists(
          overlappingBookings(
            db,
            seating,
            sql`${seating.time}::time`,
            end - start,
            now,
          ),
        ),
      ),
    )
    .orderBy(asc(diningTables.seats), asc(diningTables.label));
  const labels = new Map(tables.map((table) => [table.id, table.label]));

  for (let attempt = 1; ; attempt++) {
    try {
      const row = await db.transaction(async (tx) => {
        const seated = await onFirstFreeTable(
          tx,
          [...labels.keys()],
          async (write, tableId) => {
            await clearExpiredHolds(write, tableId, seating, endTime, now);
            const [inserted] = await write
              .insert(bookings)
              .values({
                locationId,
                tableId,
                serviceDate: seating.date,
                startTime: seating.time,
                endTime,
                partySize,
                status: "confirmed",
                source: "walk_in",
                arrival: "seated",
                arrivalMarkedAt: now,
                arrivalMarkedBy: staffId,
                reference: generateReference(),
                guestName: name,
                confirmedAt: now,
              })
              .returning({ id: bookings.id, tableId: bookings.tableId });
            return inserted;
          },
        );
        await recordBookingEvent(tx, {
          bookingId: seated.id,
          at: now,
          actor: "staff",
          staffId,
          kind: "walk_in",
          details: {},
        });
        return seated;
      });
      return { id: row.id, table: labels.get(row.tableId) ?? "", endTime };
    } catch (error) {
      if (error instanceof SlotUnavailableError) {
        throw new HostActionError(noTableMessage(partySize));
      }
      if (!isReferenceTaken(error) || attempt >= REFERENCE_ATTEMPTS) {
        throw error;
      }
    }
  }
}
