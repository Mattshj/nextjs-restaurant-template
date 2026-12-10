import {
  and,
  asc,
  between,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  notExists,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  BOOKING_CANCELLED_MESSAGE,
  BOOKING_NOT_FOUND_MESSAGE,
  BOOKING_STARTED_MESSAGE,
  BookingClosedError,
  BookingNotFoundError,
  BookingRequestError,
  HOLD_EXPIRED_MESSAGE,
  HoldExpiredError,
  HoldLimitError,
  MAX_LIVE_HOLDS_PER_CLIENT,
  TOO_MANY_LIVE_HOLDS_MESSAGE,
  HOLD_MINUTES,
  SAME_DAY_LEAD_MINUTES,
  SlotUnavailableError,
  assertValidHoldRequest,
  assertValidRequest,
  generateReference,
  minutesOfDay,
  minutesToTime,
  orderAccountBookings,
  zonedNow,
} from "@/lib/booking";
import type {
  AvailabilityRequest,
  BookingService,
  BookingSlot,
  BookingTimelineEvent,
  BookingChange,
  BookingLookup,
  ConfirmedBooking,
  GuestDetails,
  GuestStats,
  HoldClient,
  HoldRequest,
  LocationId,
  ManagedBooking,
  TableHold,
  TimeSlot,
} from "@/lib/types";

import type { Database } from "./client";
import {
  LAST_MINUTE,
  REFERENCE_ATTEMPTS,
  type Transaction,
  clearExpiredHolds,
  fitsParty,
  isOverlapConflict,
  isReferenceTaken,
  onFirstFreeTable,
  overlappingBookings,
} from "./seating";
import { listBookingTimeline, recordBookingEvent } from "./booking-events";
import { enqueueBookingEmail } from "./outbox";
import {
  bookings,
  diningTables,
  locations,
  serviceTimes,
  type BookingEmailDetails,
} from "./schema";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DatabaseAvailabilityOptions = {
  /** Clock for "today", same-day cut-offs and hold expiry. Tests inject one. */
  now?: () => Date;
};

/**
 * Availability computed from the database: a start time is open when at
 * least one table at the location seats the party and has no booking that
 * overlaps the seating.
 *
 * Rules:
 * - Start times come from `service_times` for the date's weekday; a weekday
 *   without rows is a closed day.
 * - A seating lasts the location's `seating_minutes` and must end by
 *   midnight, so late start times drop out for long seatings.
 * - Confirmed bookings block their table; holds block it until they expire,
 *   so expired holds need no cleanup job. Cancelled bookings and no-shows
 *   never block.
 * - "Today" and the same-day notice ({@link SAME_DAY_LEAD_MINUTES}) use the
 *   location's timezone, not the server's.
 * - A hold takes the smallest free table that seats the party, keeping
 *   large tables for large groups.
 * - Concurrent holds can't double-book: `bookings_no_overlap` rejects
 *   the loser's insert, which then tries the next free table.
 * - A hold made for a client records its key, and a client can have at
 *   most {@link MAX_LIVE_HOLDS_PER_CLIENT} live holds.
 *
 * @param db - Drizzle client: the app's shared one or a test database.
 */
export function createDatabaseBookingService(
  db: Database,
  { now = () => new Date() }: DatabaseAvailabilityOptions = {},
): BookingService {
  /**
   * Loads the location's settings and validates the request against today
   * in its timezone. Returns the range of start minutes bookable that day.
   */
  async function prepare<T extends AvailabilityRequest>(
    request: T,
    validate: (request: T, today: string) => void,
  ) {
    const [location] = await db
      .select({
        timezone: locations.timezone,
        seatingMinutes: locations.seatingMinutes,
      })
      .from(locations)
      .where(eq(locations.id, request.locationId));
    if (!location) {
      throw new BookingRequestError(
        `Unknown location "${request.locationId}".`,
      );
    }

    const current = now();
    const local = zonedNow(current, location.timezone);
    validate(request, local.date);

    return {
      current,
      seatingMinutes: location.seatingMinutes,
      earliest:
        request.date === local.date ? local.minutes + SAME_DAY_LEAD_MINUTES : 0,
      latest: LAST_MINUTE - location.seatingMinutes,
    };
  }

  /** Matches service times offered on the request's weekday. */
  function offeredOn(request: AvailabilityRequest) {
    return and(
      eq(serviceTimes.locationId, request.locationId),
      eq(serviceTimes.weekday, sql`extract(isodow from ${request.date}::date)`),
    );
  }

  async function getAvailability(
    request: AvailabilityRequest,
  ): Promise<TimeSlot[]> {
    return openTimes(request);
  }

  /**
   * Start times with at least one free table that seats the party.
   *
   * @param ignoreId - a booking whose own seating counts as free, e.g. the
   *   one the guest is moving.
   */
  async function openTimes(
    request: AvailabilityRequest,
    ignoreId?: string,
  ): Promise<TimeSlot[]> {
    const { current, seatingMinutes, earliest, latest } = await prepare(
      request,
      assertValidRequest,
    );
    if (earliest > latest) return [];

    const rows = await db
      .select({ startTime: serviceTimes.startTime })
      .from(serviceTimes)
      .where(
        and(
          offeredOn(request),
          between(
            serviceTimes.startTime,
            minutesToTime(earliest),
            minutesToTime(latest),
          ),
          exists(
            db
              .select({ id: diningTables.id })
              .from(diningTables)
              .where(
                and(
                  fitsParty(request),
                  notExists(
                    overlappingBookings(
                      db,
                      request,
                      serviceTimes.startTime,
                      seatingMinutes,
                      current,
                      ignoreId,
                    ),
                  ),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(serviceTimes.startTime));

    // Postgres returns `HH:mm:ss`; the UI works in `HH:mm`.
    return rows.map((row) => ({ time: row.startTime.slice(0, 5) }));
  }

  /**
   * Validates a request for a specific start time and lists the tables free
   * for it, smallest first, keeping large tables for large groups.
   *
   * @throws {SlotUnavailableError} if the time isn't bookable that day.
   */
  async function freeTablesFor(request: HoldRequest, ignoreId?: string) {
    const prepared = await prepare(request, assertValidHoldRequest);
    const { current, seatingMinutes, earliest, latest } = prepared;

    const start = minutesOfDay(request.time);
    if (start < earliest || start > latest) {
      throw new SlotUnavailableError("That time is no longer available.");
    }

    const tables = await db
      .select({ id: diningTables.id })
      .from(diningTables)
      .where(
        and(
          fitsParty(request),
          exists(
            db
              .select({ id: serviceTimes.id })
              .from(serviceTimes)
              .where(
                and(
                  offeredOn(request),
                  eq(serviceTimes.startTime, request.time),
                ),
              ),
          ),
          notExists(
            overlappingBookings(
              db,
              request,
              sql`${request.time}::time`,
              seatingMinutes,
              current,
              ignoreId,
            ),
          ),
        ),
      )
      .orderBy(asc(diningTables.seats), asc(diningTables.label));

    return {
      ...prepared,
      tables: tables.map((table) => table.id),
      endTime: minutesToTime(start + seatingMinutes),
    };
  }

  async function holdTable(
    request: HoldRequest,
    client?: HoldClient,
  ): Promise<TableHold> {
    const { current, tables, endTime } = await freeTablesFor(request);
    const expiresAt = new Date(current.getTime() + HOLD_MINUTES * 60_000);

    return db.transaction(async (tx) => {
      if (client) await assertUnderHoldCap(tx, client, current);

      const hold = await onFirstFreeTable(
        tx,
        tables,
        async (attempt, tableId) => {
          await clearExpiredHolds(attempt, tableId, request, endTime, current);
          const [row] = await attempt
            .insert(bookings)
            .values({
              locationId: request.locationId,
              tableId,
              serviceDate: request.date,
              startTime: request.time,
              endTime,
              partySize: request.partySize,
              status: "held",
              holdExpiresAt: expiresAt,
              holderKey: client?.key ?? null,
            })
            .returning({ id: bookings.id });
          return row;
        },
      );
      return toTableHold(hold.id, request, expiresAt);
    });
  }

  /**
   * Rejects a client that already has {@link MAX_LIVE_HOLDS_PER_CLIENT}
   * live holds. The advisory lock, released when the transaction ends,
   * makes one client's hold requests take turns, so a burst of them can't
   * all pass the count before any of them inserts.
   */
  async function assertUnderHoldCap(
    tx: Transaction,
    client: HoldClient,
    current: Date,
  ) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`hold-cap:${client.key}`}, 0))`,
    );
    const live = await tx.$count(
      bookings,
      and(
        eq(bookings.holderKey, client.key),
        eq(bookings.status, "held"),
        gt(bookings.holdExpiresAt, current),
      ),
    );
    if (live >= MAX_LIVE_HOLDS_PER_CLIENT) {
      throw new HoldLimitError(TOO_MANY_LIVE_HOLDS_MESSAGE);
    }
  }

  async function releaseHold(holdId: string): Promise<void> {
    // Hold ids are random UUIDs; anything else can't match, and would make
    // Postgres reject the query.
    if (!UUID_PATTERN.test(holdId)) return;
    await db
      .delete(bookings)
      .where(and(eq(bookings.id, holdId), eq(bookings.status, "held")));
  }

  async function confirmBooking(
    holdId: string,
    details: GuestDetails,
  ): Promise<ConfirmedBooking> {
    if (!UUID_PATTERN.test(holdId)) {
      throw new HoldExpiredError(HOLD_EXPIRED_MESSAGE);
    }
    const current = now();

    for (let attempt = 1; ; attempt++) {
      try {
        // One statement: only a hold that is still live becomes a booking,
        // so a hold can't expire, be released or be confirmed twice midway.
        // The confirmation email and the booking's first event are written
        // in the same transaction.
        const confirmed = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(bookings)
            .set({
              status: "confirmed",
              holdExpiresAt: null,
              // Limits only count live holds; the key has done its job.
              holderKey: null,
              reference: generateReference(),
              guestName: details.name,
              guestEmail: details.email,
              guestPhone: details.phone,
              notes: details.notes || null,
              confirmedAt: current,
            })
            .where(
              and(
                eq(bookings.id, holdId),
                eq(bookings.status, "held"),
                gt(bookings.holdExpiresAt, current),
              ),
            )
            .returning({
              id: bookings.id,
              reference: bookings.reference,
              locationId: bookings.locationId,
              date: bookings.serviceDate,
              time: bookings.startTime,
              endTime: bookings.endTime,
              partySize: bookings.partySize,
              timeZone: sql<string>`(select ${locations.timezone} from ${locations} where ${locations.id} = ${bookings.locationId})`,
            });
          if (!row) throw new HoldExpiredError(HOLD_EXPIRED_MESSAGE);

          const booking: ConfirmedBooking = {
            id: row.id,
            // Set by this update; the column is only nullable for holds.
            reference: row.reference!,
            request: {
              locationId: row.locationId as LocationId,
              date: row.date,
              partySize: row.partySize,
              time: row.time.slice(0, 5),
            },
            guestName: details.name,
            seating: {
              endTime: row.endTime.slice(0, 5),
              timeZone: row.timeZone,
            },
          };
          await enqueueBookingEmail(tx, {
            kind: "booking_confirmed",
            bookingId: booking.id,
            recipient: details.email,
            details: emailDetails(booking),
          });
          await recordBookingEvent(tx, {
            bookingId: booking.id,
            at: current,
            actor: "guest",
            staffId: null,
            kind: "confirmed",
            details: {},
          });
          return booking;
        });
        return confirmed;
      } catch (error) {
        if (!isReferenceTaken(error) || attempt >= REFERENCE_ATTEMPTS) {
          throw error;
        }
      }
    }
  }

  /**
   * The confirmed or cancelled booking matching a lookup, and whether it
   * can still be changed online (confirmed, and not yet started in its
   * location's timezone).
   *
   * @throws {BookingNotFoundError} if nothing matches both reference and
   *   email; holds have no reference, so they never match.
   */
  async function findOwned(lookup: BookingLookup) {
    const [row] = await guestBookings(
      and(
        eq(bookings.reference, lookup.reference),
        sql`lower(${bookings.guestEmail}) = lower(${lookup.email})`,
      ),
    );
    if (!row) throw new BookingNotFoundError(BOOKING_NOT_FOUND_MESSAGE);
    // It matched the lookup's email, so it's set.
    return { id: row.id, booking: toManaged(row), email: row.guestEmail! };
  }

  /**
   * Confirmed and cancelled bookings matching `where`, with what
   * {@link toManaged} needs. Holds are never a guest's booking.
   */
  function guestBookings(where: SQL | undefined) {
    return db
      .select({
        id: bookings.id,
        reference: bookings.reference,
        status: bookings.status,
        locationId: bookings.locationId,
        date: bookings.serviceDate,
        time: bookings.startTime,
        endTime: bookings.endTime,
        partySize: bookings.partySize,
        guestName: bookings.guestName,
        guestEmail: bookings.guestEmail,
        arrival: bookings.arrival,
        timezone: locations.timezone,
      })
      .from(bookings)
      .innerJoin(locations, eq(locations.id, bookings.locationId))
      .where(and(where, inArray(bookings.status, ["confirmed", "cancelled"])));
  }

  /**
   * A booking as its guest sees it, and whether it can still be changed
   * online: confirmed, and not yet started in its location's timezone.
   */
  function toManaged(
    row: Awaited<ReturnType<typeof guestBookings>>[number],
  ): ManagedBooking {
    const local = zonedNow(now(), row.timezone);
    // Started by the clock, or early: a host has seated the party.
    const started =
      row.arrival !== null ||
      row.date < local.date ||
      (row.date === local.date && minutesOfDay(row.time) <= local.minutes);
    return {
      // Confirmed and cancelled bookings always have one.
      reference: row.reference!,
      status: row.status === "cancelled" ? "cancelled" : "confirmed",
      request: {
        locationId: row.locationId as LocationId,
        date: row.date,
        time: row.time.slice(0, 5),
        partySize: row.partySize,
      },
      guestName: row.guestName ?? "",
      canChange: row.status === "confirmed" && !started,
      seating: { endTime: row.endTime.slice(0, 5), timeZone: row.timezone },
    };
  }

  /**
   * Every booking made with `email`, in any case. Uses the
   * `bookings_guest_email_idx` expression index on `lower(guest_email)`.
   */
  async function listBookingsForEmail(
    email: string,
  ): Promise<ManagedBooking[]> {
    const rows = await guestBookings(
      sql`lower(${bookings.guestEmail}) = lower(${email})`,
    );
    return orderAccountBookings(rows.map(toManaged));
  }

  /**
   * Two grouped queries on the same `lower(guest_email)` index as
   * {@link listBookingsForEmail}: the counts, then the favourite location.
   *
   * "Upcoming" is {@link toManaged}'s `canChange` in SQL: confirmed, not
   * marked, and starting after the current minute in the location's
   * timezone. Visits are bookings whose arrival is `seated` now: the
   * history records every mark and undo, and this is where they end up,
   * including for bookings seated before the history existed.
   */
  async function getGuestStats(email: string): Promise<GuestStats> {
    const mine = and(
      sql`lower(${bookings.guestEmail}) = lower(${email})`,
      inArray(bookings.status, ["confirmed", "cancelled"]),
    );
    const localNow = sql`date_trunc('minute', ${now().toISOString()}::timestamptz at time zone ${locations.timezone})`;
    const [counts] = await db
      .select({
        upcoming:
          sql<number>`count(*) filter (where ${bookings.status} = 'confirmed' and ${bookings.arrival} is null and ${bookings.serviceDate} + ${bookings.startTime} > ${localNow})`.mapWith(
            Number,
          ),
        visits:
          sql<number>`count(*) filter (where ${bookings.arrival} = 'seated')`.mapWith(
            Number,
          ),
      })
      .from(bookings)
      .innerJoin(locations, eq(locations.id, bookings.locationId))
      .where(mine);

    const [favourite] = await db
      .select({ locationId: bookings.locationId })
      .from(bookings)
      .where(
        and(
          sql`lower(${bookings.guestEmail}) = lower(${email})`,
          eq(bookings.status, "confirmed"),
        ),
      )
      .groupBy(bookings.locationId)
      .having(sql`count(*) >= 2`)
      .orderBy(
        sql`count(*) desc`,
        sql`max(${bookings.serviceDate}) desc`,
        asc(bookings.locationId),
      )
      .limit(1);

    return {
      upcoming: counts.upcoming,
      visits: counts.visits,
      favouriteLocation: (favourite?.locationId as LocationId) ?? null,
    };
  }

  /** {@link findOwned}, for a booking that must still be changeable. */
  async function findChangeable(lookup: BookingLookup) {
    const found = await findOwned(lookup);
    if (!found.booking.canChange) {
      throw new BookingClosedError(
        found.booking.status === "cancelled"
          ? BOOKING_CANCELLED_MESSAGE
          : BOOKING_STARTED_MESSAGE,
      );
    }
    return found;
  }

  async function findBooking(lookup: BookingLookup): Promise<ManagedBooking> {
    return (await findOwned(lookup)).booking;
  }

  async function getTimesForChange(
    lookup: BookingLookup,
    search: Pick<BookingChange, "date" | "partySize">,
  ): Promise<TimeSlot[]> {
    const { id, booking } = await findChangeable(lookup);
    return openTimes({ locationId: booking.request.locationId, ...search }, id);
  }

  async function changeBooking(
    lookup: BookingLookup,
    change: BookingChange,
  ): Promise<ManagedBooking> {
    const { id, booking, email } = await findChangeable(lookup);
    const request: HoldRequest = {
      locationId: booking.request.locationId,
      date: change.date,
      time: change.time,
      partySize: change.partySize,
    };
    const { current, tables, endTime } = await freeTablesFor(request, id);

    return db.transaction(async (tx) => {
      // One UPDATE per table: the exclusion constraint checks the moved row
      // against every other booking, but never against its own old seating.
      await onFirstFreeTable(tx, tables, async (attempt, tableId) => {
        await clearExpiredHolds(attempt, tableId, request, endTime, current);
        const [row] = await attempt
          .update(bookings)
          .set({
            tableId,
            serviceDate: request.date,
            startTime: request.time,
            endTime,
            partySize: request.partySize,
          })
          .where(
            and(
              eq(bookings.id, id),
              eq(bookings.status, "confirmed"),
              // A host may have seated them since it was looked up.
              isNull(bookings.arrival),
            ),
          )
          .returning({ id: bookings.id });
        // Cancelled in the meantime, e.g. from another tab.
        if (!row) throw new BookingClosedError(BOOKING_CANCELLED_MESSAGE);
        return row;
      });
      const changed = { ...booking, request };
      await enqueueBookingEmail(tx, {
        kind: "booking_changed",
        bookingId: id,
        recipient: email,
        details: emailDetails(changed),
      });
      await recordBookingEvent(tx, {
        bookingId: id,
        at: current,
        actor: "guest",
        staffId: null,
        kind: "changed",
        details: { from: slotOf(booking), to: slotOf(changed) },
      });
      return changed;
    });
  }

  async function cancelBooking(lookup: BookingLookup): Promise<ManagedBooking> {
    const { id, booking, email } = await findChangeable(lookup);
    const current = now();
    return db.transaction(async (tx) => {
      const [row] = await tx
        .update(bookings)
        .set({ status: "cancelled", cancelledAt: current })
        .where(
          and(
            eq(bookings.id, id),
            eq(bookings.status, "confirmed"),
            // A host may have seated them since it was looked up.
            isNull(bookings.arrival),
          ),
        )
        .returning({ id: bookings.id });
      if (!row) throw new BookingClosedError(BOOKING_CANCELLED_MESSAGE);
      await enqueueBookingEmail(tx, {
        kind: "booking_cancelled",
        bookingId: id,
        recipient: email,
        details: emailDetails(booking),
      });
      await recordBookingEvent(tx, {
        bookingId: id,
        at: current,
        actor: "guest",
        staffId: null,
        kind: "cancelled",
        details: {},
      });
      const cancelled: ManagedBooking = {
        ...booking,
        status: "cancelled",
        canChange: false,
      };
      return cancelled;
    });
  }

  async function getBookingTimeline(
    lookup: BookingLookup,
  ): Promise<BookingTimelineEvent[]> {
    const { id } = await findOwned(lookup);
    return listBookingTimeline(db, id);
  }

  return {
    getAvailability,
    holdTable,
    releaseHold,
    confirmBooking,
    findBooking,
    listBookingsForEmail,
    getGuestStats,
    getTimesForChange,
    changeBooking,
    cancelBooking,
    getBookingTimeline,
  };
}

/** A booking's date, time and party size, for its history. */
function slotOf(booking: { request: HoldRequest }): BookingSlot {
  const { date, time, partySize } = booking.request;
  return { date, time, partySize };
}

/** What an email about a booking says, as the booking stands now. */
function emailDetails(booking: {
  reference: string;
  guestName: string;
  request: HoldRequest;
}): BookingEmailDetails {
  return {
    reference: booking.reference,
    guestName: booking.guestName,
    locationId: booking.request.locationId,
    date: booking.request.date,
    time: booking.request.time,
    partySize: booking.request.partySize,
  };
}

function toTableHold(
  id: string,
  request: HoldRequest,
  expiresAt: Date,
): TableHold {
  return {
    id,
    // Only the fields the guest asked for, never extra input.
    request: {
      locationId: request.locationId,
      date: request.date,
      partySize: request.partySize,
      time: request.time,
    },
    expiresAt,
  };
}

export { isOverlapConflict, isReferenceTaken };
