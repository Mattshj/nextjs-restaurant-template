import {
  and,
  asc,
  between,
  eq,
  exists,
  gt,
  gte,
  lt,
  lte,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import postgres from "postgres";

import {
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
  zonedNow,
} from "@/lib/booking";
import type {
  AvailabilityRequest,
  AvailabilityService,
  ConfirmedBooking,
  GuestDetails,
  HoldClient,
  HoldRequest,
  LocationId,
  TableHold,
  TimeSlot,
} from "@/lib/types";

import type { Database } from "./client";
import {
  BOOKINGS_NO_OVERLAP,
  bookings,
  diningTables,
  locations,
  serviceTimes,
} from "./schema";

/** Last minute of the day: seatings must end by then (`bookings_time_order`). */
const LAST_MINUTE = 24 * 60 - 1;

/** A transaction (or savepoint) on {@link Database}. */
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** PostgreSQL error codes for a broken exclusion and unique constraint. */
const EXCLUSION_VIOLATION = "23P01";
const UNIQUE_VIOLATION = "23505";

const BOOKINGS_REFERENCE_UNIQUE = "bookings_reference_unique";

/** Draws of a new reference before giving up; a clash is already ~1 in 10⁶. */
const REFERENCE_ATTEMPTS = 3;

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
 *   so expired holds need no cleanup job. Cancelled bookings never block.
 * - "Today" and the same-day notice ({@link SAME_DAY_LEAD_MINUTES}) use the
 *   location's timezone, not the server's.
 * - A hold takes the smallest free table that seats the party, keeping
 *   large tables for large groups.
 * - Concurrent holds can't double-book: {@link BOOKINGS_NO_OVERLAP} rejects
 *   the loser's insert, which then tries the next free table.
 * - A hold made for a client records its key, and a client can have at
 *   most {@link MAX_LIVE_HOLDS_PER_CLIENT} live holds.
 *
 * @param db - Drizzle client: the app's shared one or a test database.
 */
export function createDatabaseAvailabilityService(
  db: Database,
  { now = () => new Date() }: DatabaseAvailabilityOptions = {},
): AvailabilityService {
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

  /** Tables at the location big enough for the party. */
  function fitsParty(request: AvailabilityRequest) {
    return and(
      eq(diningTables.locationId, request.locationId),
      gte(diningTables.seats, request.partySize),
    );
  }

  /**
   * Bookings on the enclosing query's table that overlap a seating from
   * `start` that day. `start` is a column or an `HH:mm` value.
   */
  function overlappingBookings(
    request: AvailabilityRequest,
    start: SQL | typeof serviceTimes.startTime,
    seatingMinutes: number,
    current: Date,
  ) {
    return db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.tableId, diningTables.id),
          eq(bookings.serviceDate, request.date),
          // Half-open intervals: a seating may start when the last one ends.
          lt(
            bookings.startTime,
            sql`${start} + make_interval(mins => ${seatingMinutes})`,
          ),
          gt(bookings.endTime, start),
          or(
            eq(bookings.status, "confirmed"),
            and(
              eq(bookings.status, "held"),
              gt(bookings.holdExpiresAt, current),
            ),
          ),
        ),
      );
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
                      request,
                      serviceTimes.startTime,
                      seatingMinutes,
                      current,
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

  async function holdTable(
    request: HoldRequest,
    client?: HoldClient,
  ): Promise<TableHold> {
    const { current, seatingMinutes, earliest, latest } = await prepare(
      request,
      assertValidHoldRequest,
    );

    const start = minutesOfDay(request.time);
    if (start < earliest || start > latest) {
      throw new SlotUnavailableError("That time is no longer available.");
    }

    const candidates = await db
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
              request,
              sql`${request.time}::time`,
              seatingMinutes,
              current,
            ),
          ),
        ),
      )
      .orderBy(asc(diningTables.seats), asc(diningTables.label));

    const endTime = minutesToTime(start + seatingMinutes);
    const expiresAt = new Date(current.getTime() + HOLD_MINUTES * 60_000);

    return db.transaction(async (tx) => {
      if (client) await assertUnderHoldCap(tx, client, current);

      // The check above can be stale by the time we insert: another guest
      // may take the same table in between. BOOKINGS_NO_OVERLAP makes the
      // database the referee, so a lost race fails the insert and we try
      // the next table.
      for (const table of candidates) {
        try {
          // A savepoint, so losing one table doesn't abort the transaction.
          const hold = await tx.transaction(async (attempt) => {
            await clearExpiredHolds(
              attempt,
              table.id,
              request,
              endTime,
              current,
            );
            const [row] = await attempt
              .insert(bookings)
              .values({
                locationId: request.locationId,
                tableId: table.id,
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
          });
          return toTableHold(hold.id, request, expiresAt);
        } catch (error) {
          if (!isOverlapConflict(error)) throw error;
        }
      }
      throw new SlotUnavailableError("That time is no longer available.");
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

  /**
   * Deletes expired holds on a table that overlap the requested seating
   * (`request.time` to `end`). They no longer block the table for guests,
   * but {@link BOOKINGS_NO_OVERLAP} still counts them. Safe to race:
   * deleting twice is harmless, and the constraint still decides who gets
   * the table.
   */
  async function clearExpiredHolds(
    tx: Transaction,
    tableId: string,
    request: HoldRequest,
    end: string,
    current: Date,
  ) {
    await tx
      .delete(bookings)
      .where(
        and(
          eq(bookings.tableId, tableId),
          eq(bookings.serviceDate, request.date),
          eq(bookings.status, "held"),
          lte(bookings.holdExpiresAt, current),
          lt(bookings.startTime, end),
          gt(bookings.endTime, request.time),
        ),
      );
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
        const [row] = await db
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
            partySize: bookings.partySize,
          });
        if (!row) throw new HoldExpiredError(HOLD_EXPIRED_MESSAGE);

        return {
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
        };
      } catch (error) {
        if (!isReferenceTaken(error) || attempt >= REFERENCE_ATTEMPTS) {
          throw error;
        }
      }
    }
  }

  return { getAvailability, holdTable, releaseHold, confirmBooking };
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

/**
 * Whether a query failed on {@link BOOKINGS_NO_OVERLAP}: another request
 * took the table first.
 */
export function isOverlapConflict(error: unknown): boolean {
  return violates(error, EXCLUSION_VIOLATION, BOOKINGS_NO_OVERLAP);
}

/** Whether a query failed because a new booking reference was already taken. */
export function isReferenceTaken(error: unknown): boolean {
  return violates(error, UNIQUE_VIOLATION, BOOKINGS_REFERENCE_UNIQUE);
}

/**
 * Whether a query failed on the named constraint with the given error code.
 * Drizzle wraps driver errors, so this follows `cause` down to the
 * PostgreSQL error.
 */
function violates(error: unknown, code: string, constraint: string): boolean {
  for (
    let current: unknown = error;
    current instanceof Error;
    current = current.cause
  ) {
    if (current instanceof postgres.PostgresError) {
      return current.code === code && current.constraint_name === constraint;
    }
  }
  return false;
}
