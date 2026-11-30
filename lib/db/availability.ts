import {
  and,
  asc,
  between,
  eq,
  exists,
  gt,
  gte,
  lt,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  BookingRequestError,
  HOLD_MINUTES,
  SAME_DAY_LEAD_MINUTES,
  SlotUnavailableError,
  assertValidHoldRequest,
  assertValidRequest,
  minutesOfDay,
  minutesToTime,
  zonedNow,
} from "@/lib/booking";
import type {
  AvailabilityRequest,
  AvailabilityService,
  HoldRequest,
  TableHold,
  TimeSlot,
} from "@/lib/types";

import type { Database } from "./client";
import { bookings, diningTables, locations, serviceTimes } from "./schema";

/** Last minute of the day: seatings must end by then (`bookings_time_order`). */
const LAST_MINUTE = 24 * 60 - 1;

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
 *
 * Two guests holding the last table at the same moment can both succeed
 * here; making that impossible is issue #15.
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

  async function holdTable(request: HoldRequest): Promise<TableHold> {
    const { current, seatingMinutes, earliest, latest } = await prepare(
      request,
      assertValidHoldRequest,
    );

    const start = minutesOfDay(request.time);
    if (start < earliest || start > latest) {
      throw new SlotUnavailableError("That time is no longer available.");
    }

    const [table] = await db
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
      .orderBy(asc(diningTables.seats), asc(diningTables.label))
      .limit(1);
    if (!table) {
      throw new SlotUnavailableError("That time is no longer available.");
    }

    const expiresAt = new Date(current.getTime() + HOLD_MINUTES * 60_000);
    const [hold] = await db
      .insert(bookings)
      .values({
        locationId: request.locationId,
        tableId: table.id,
        serviceDate: request.date,
        startTime: request.time,
        endTime: minutesToTime(start + seatingMinutes),
        partySize: request.partySize,
        status: "held",
        holdExpiresAt: expiresAt,
      })
      .returning({ id: bookings.id });

    return {
      id: hold.id,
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

  async function releaseHold(holdId: string): Promise<void> {
    // Hold ids are random UUIDs; anything else can't match, and would make
    // Postgres reject the query.
    if (!UUID_PATTERN.test(holdId)) return;
    await db
      .delete(bookings)
      .where(and(eq(bookings.id, holdId), eq(bookings.status, "held")));
  }

  return { getAvailability, holdTable, releaseHold };
}
