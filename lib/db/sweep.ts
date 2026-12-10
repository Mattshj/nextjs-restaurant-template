import { and, eq, inArray, lt, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

import type { Database } from "./client";
import {
  authVerifications,
  bookings,
  emailOutbox,
  guestSessions,
  guestVerifications,
  rateLimits,
  staffSessions,
} from "./schema";

/*
 * The worker's sweep: deletes rows nothing reads any more, so tables stay
 * small and personal data isn't kept longer than it is needed. Nothing
 * depends on it for correctness: requests already ignore expired holds,
 * stale rate-limit windows and expired sessions.
 */

/**
 * How long an expired hold is kept. A guest confirming just after expiry
 * gets "hold expired" either way, but keeping it a while leaves the
 * request that expired it to clear it first.
 */
export const HOLD_KEEP_MINUTES = 60;

/**
 * How long a rate-limit row is kept after its window started. Must be
 * longer than every limiter's window, or a client could reset its count
 * by waiting for the sweep (a unit test checks this).
 */
export const RATE_LIMIT_KEEP_HOURS = 24;

/** How long a sent or failed email is kept, e.g. to look into a complaint. */
export const EMAIL_KEEP_DAYS = 30;

/** Rows deleted per statement, so no sweep holds many locks at once. */
export const SWEEP_BATCH_SIZE = 500;

/** How many rows of each kind one sweep deleted. */
export type SweepResult = {
  holds: number;
  rateLimits: number;
  emails: number;
  sessions: number;
  verifications: number;
};

/**
 * Deletes rows matching `where` from `table`, a batch at a time, skipping
 * rows a request has locked: the sweep never waits on a request, so it
 * can't deadlock with one, and a skipped row goes next time.
 *
 * @returns how many rows were deleted.
 */
async function deleteInBatches(
  db: Database,
  table: PgTable,
  id: PgColumn,
  where: SQL | undefined,
  batchSize: number,
): Promise<number> {
  let total = 0;
  for (;;) {
    const batch = db
      .select({ id })
      .from(table)
      .where(where)
      .limit(batchSize)
      .for("update", { skipLocked: true });
    const deleted = await db
      .delete(table)
      .where(inArray(id, batch))
      .returning({ id });
    total += deleted.length;
    if (deleted.length < batchSize) return total;
  }
}

/**
 * Deletes what has outlived its use:
 * - holds that expired over {@link HOLD_KEEP_MINUTES} ago;
 * - rate-limit rows whose window started over
 *   {@link RATE_LIMIT_KEEP_HOURS} ago;
 * - emails sent or given up on, queued over {@link EMAIL_KEEP_DAYS} ago
 *   (pending ones are never touched);
 * - expired staff and guest sessions and verification tokens.
 *
 * Safe to run from several workers at once.
 */
export async function sweep(
  db: Database,
  {
    now = new Date(),
    batchSize = SWEEP_BATCH_SIZE,
  }: { now?: Date; batchSize?: number } = {},
): Promise<SweepResult> {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const remove = (table: PgTable, id: PgColumn, where: SQL | undefined) =>
    deleteInBatches(db, table, id, where, batchSize);

  const holds = await remove(
    bookings,
    bookings.id,
    and(
      eq(bookings.status, "held"),
      lt(bookings.holdExpiresAt, ago(HOLD_KEEP_MINUTES)),
    ),
  );
  const limits = await remove(
    rateLimits,
    rateLimits.key,
    lt(rateLimits.windowStartedAt, ago(RATE_LIMIT_KEEP_HOURS * 60)),
  );
  const emails = await remove(
    emailOutbox,
    emailOutbox.id,
    and(
      inArray(emailOutbox.status, ["sent", "failed"]),
      lt(emailOutbox.createdAt, ago(EMAIL_KEEP_DAYS * 24 * 60)),
    ),
  );
  const sessions =
    (await remove(
      staffSessions,
      staffSessions.id,
      lt(staffSessions.expiresAt, now),
    )) +
    (await remove(
      guestSessions,
      guestSessions.id,
      lt(guestSessions.expiresAt, now),
    ));
  const verifications =
    (await remove(
      authVerifications,
      authVerifications.id,
      lt(authVerifications.expiresAt, now),
    )) +
    (await remove(
      guestVerifications,
      guestVerifications.id,
      lt(guestVerifications.expiresAt, now),
    ));

  return { holds, rateLimits: limits, emails, sessions, verifications };
}
