import {
  and,
  eq,
  gt,
  gte,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { SlotUnavailableError } from "@/lib/booking";
import type { AvailabilityRequest } from "@/lib/types";

import type { Database } from "./client";
import { EXCLUSION_VIOLATION, UNIQUE_VIOLATION, violates } from "./errors";
import {
  BOOKINGS_NO_OVERLAP,
  bookings,
  diningTables,
  type serviceTimes,
} from "./schema";

/*
 * Building blocks for putting a party at a table, shared by online
 * bookings (lib/db/availability.ts) and walk-ins (lib/db/host.ts), so both
 * follow the same rules and the same constraint referees both.
 */

/** Last minute of the day: seatings must end by then (`bookings_time_order`). */
export const LAST_MINUTE = 24 * 60 - 1;

/** A transaction (or savepoint) on {@link Database}. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const BOOKINGS_REFERENCE_UNIQUE = "bookings_reference_unique";

/** Draws of a new reference before giving up; a clash is already ~1 in 10⁶. */
export const REFERENCE_ATTEMPTS = 3;

/** Tables at the location big enough for the party. */
export function fitsParty(
  request: Pick<AvailabilityRequest, "locationId" | "partySize">,
) {
  return and(
    eq(diningTables.locationId, request.locationId),
    gte(diningTables.seats, request.partySize),
  );
}

/**
 * Bookings that hold their table: confirmed ones, unless the guest was a
 * no-show, and holds that haven't expired. Matches {@link
 * BOOKINGS_NO_OVERLAP} except for expired holds, which the constraint
 * still counts (see {@link clearExpiredHolds}).
 */
export function blocksTable(current: Date) {
  return or(
    and(
      eq(bookings.status, "confirmed"),
      or(isNull(bookings.arrival), ne(bookings.arrival, "no_show")),
    ),
    and(eq(bookings.status, "held"), gt(bookings.holdExpiresAt, current)),
  );
}

/**
 * Bookings on the enclosing query's table that overlap a seating from
 * `start` that day. `start` is a column or an `HH:mm` value; `ignoreId`
 * is a booking to leave out, such as the one being moved.
 */
export function overlappingBookings(
  db: Database,
  request: Pick<AvailabilityRequest, "date">,
  start: SQL | typeof serviceTimes.startTime,
  seatingMinutes: number,
  current: Date,
  ignoreId?: string,
) {
  return db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.tableId, diningTables.id),
        eq(bookings.serviceDate, request.date),
        ignoreId ? ne(bookings.id, ignoreId) : undefined,
        // Half-open intervals: a seating may start when the last one ends.
        lt(
          bookings.startTime,
          sql`${start} + make_interval(mins => ${seatingMinutes})`,
        ),
        gt(bookings.endTime, start),
        blocksTable(current),
      ),
    );
}

/**
 * Makes writes to one table's seatings take turns until the transaction
 * ends. {@link BOOKINGS_NO_OVERLAP} is checked after each row is written,
 * so two transactions writing overlapping rows at the same moment would
 * each wait for the other: a deadlock PostgreSQL only breaks after a
 * second, failing one of them. Taking turns, the second writer sees the
 * first one's committed row and fails the constraint straight away.
 *
 * Call it before any write that can bring a row into the constraint.
 * Writers that lock several tables must lock them in one order (callers
 * use seats, then label), so two of them can't wait for each other.
 */
export async function lockTable(tx: Transaction, tableId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`table:${tableId}`}, 0))`,
  );
}

/**
 * Runs `write` for each table in turn until one succeeds. The list of
 * free tables can be stale by the time we write: another guest may take
 * one in between. BOOKINGS_NO_OVERLAP makes the database the referee, so
 * a lost race fails the write and we try the next table. Each attempt is
 * a savepoint, so losing one doesn't abort the transaction; the table's
 * lock (see {@link lockTable}) is kept until the transaction ends.
 *
 * @param tableIds - in one consistent order: seats, then label.
 * @throws {SlotUnavailableError} if every table was taken.
 */
export async function onFirstFreeTable<T>(
  tx: Transaction,
  tableIds: string[],
  write: (attempt: Transaction, tableId: string) => Promise<T>,
): Promise<T> {
  for (const tableId of tableIds) {
    try {
      return await tx.transaction(async (attempt) => {
        await lockTable(attempt, tableId);
        return write(attempt, tableId);
      });
    } catch (error) {
      if (!isOverlapConflict(error)) throw error;
    }
  }
  throw new SlotUnavailableError("That time is no longer available.");
}

/**
 * Deletes expired holds on a table that overlap the seating from
 * `seating.time` to `end` on `seating.date`. They no longer block the
 * table for guests, but {@link BOOKINGS_NO_OVERLAP} still counts them. Safe
 * to race: deleting twice is harmless, and the constraint still decides
 * who gets the table.
 */
export async function clearExpiredHolds(
  tx: Transaction,
  tableId: string,
  seating: { date: string; time: string },
  end: string,
  current: Date,
) {
  await tx
    .delete(bookings)
    .where(
      and(
        eq(bookings.tableId, tableId),
        eq(bookings.serviceDate, seating.date),
        eq(bookings.status, "held"),
        lte(bookings.holdExpiresAt, current),
        lt(bookings.startTime, end),
        gt(bookings.endTime, seating.time),
      ),
    );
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
