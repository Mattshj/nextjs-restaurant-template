import { sql } from "drizzle-orm";

import type { RateLimiter } from "@/lib/types";

import type { Database } from "./client";
import { rateLimits } from "./schema";

type DatabaseRateLimiterOptions = {
  /** Prefix for every key, so limits for different actions never share a count. */
  name: string;
  /** Attempts allowed per key in each window. */
  limit: number;
  windowMinutes: number;
  /** Clock for the windows. Tests inject one. */
  now?: () => Date;
};

/**
 * A fixed-window rate limiter stored in PostgreSQL, so every server
 * instance shares one count per key and restarts don't reset it.
 *
 * Each attempt is a single upsert: it starts a new window when the old one
 * has ended, otherwise adds one, and returns the count. Concurrent attempts
 * for one key queue on its row, so none is lost.
 *
 * @param db - Drizzle client: the app's shared one or a test database.
 */
export function createDatabaseRateLimiter(
  db: Database,
  {
    name,
    limit,
    windowMinutes,
    now = () => new Date(),
  }: DatabaseRateLimiterOptions,
): RateLimiter {
  return {
    async consume(key) {
      const current = now();
      const windowStart = new Date(current.getTime() - windowMinutes * 60_000);
      // In ON CONFLICT DO UPDATE, the table's columns are the existing row.
      const windowEnded = sql`${rateLimits.windowStartedAt} <= ${windowStart.toISOString()}::timestamptz`;

      const [row] = await db
        .insert(rateLimits)
        .values({
          key: `${name}:${key}`,
          windowStartedAt: current,
          attempts: 1,
        })
        .onConflictDoUpdate({
          target: rateLimits.key,
          set: {
            attempts: sql`case when ${windowEnded} then 1 else ${rateLimits.attempts} + 1 end`,
            windowStartedAt: sql`case when ${windowEnded} then ${current.toISOString()}::timestamptz else ${rateLimits.windowStartedAt} end`,
          },
        })
        .returning({ attempts: rateLimits.attempts });

      return row.attempts <= limit;
    },
  };
}
