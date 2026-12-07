import "server-only";

import {
  HOLD_ATTEMPTS_PER_WINDOW,
  HOLD_ATTEMPT_WINDOW_MINUTES,
} from "@/lib/booking";
import { getDb } from "@/lib/db";
import { createDatabaseAvailabilityService } from "@/lib/db/availability";
import { createDatabaseRateLimiter } from "@/lib/db/rate-limit";
import { createMockAvailabilityService } from "@/lib/mock/availability";
import { createMemoryRateLimiter } from "@/lib/mock/rate-limit";
import type { AvailabilityService, RateLimiter } from "@/lib/types";

let service: AvailabilityService | undefined;
let holdRateLimiter: RateLimiter | undefined;

/**
 * The availability service behind the booking Server Actions, and the single
 * place that picks it (see docs/architecture/c4.md):
 *
 * - `AVAILABILITY_SOURCE=database` (the default): PostgreSQL via `DATABASE_URL`.
 * - `AVAILABILITY_SOURCE=mock`: the in-memory mock, for demos and end-to-end
 *   tests without a database. Its holds live in this server process only.
 *
 * Created on first use, so building and prerendering never need a database.
 *
 * @throws if `AVAILABILITY_SOURCE` has another value, or the database
 *   source is chosen without `DATABASE_URL`.
 */
export function getAvailabilityService(): AvailabilityService {
  service ??= createService(availabilitySource());
  return service;
}

/**
 * Limits hold attempts per client ({@link HOLD_ATTEMPTS_PER_WINDOW} per
 * {@link HOLD_ATTEMPT_WINDOW_MINUTES} minutes). Stored with the availability
 * source: in PostgreSQL, shared by every server instance, or in memory with
 * the mock.
 */
export function getHoldRateLimiter(): RateLimiter {
  const options = {
    limit: HOLD_ATTEMPTS_PER_WINDOW,
    windowMinutes: HOLD_ATTEMPT_WINDOW_MINUTES,
  };
  holdRateLimiter ??=
    availabilitySource() === "mock"
      ? createMemoryRateLimiter(options)
      : createDatabaseRateLimiter(getDb(), { name: "hold", ...options });
  return holdRateLimiter;
}

/** @throws if `AVAILABILITY_SOURCE` is set to anything else. */
function availabilitySource(): "database" | "mock" {
  const source = process.env.AVAILABILITY_SOURCE ?? "database";
  if (source !== "database" && source !== "mock") {
    throw new Error(
      `AVAILABILITY_SOURCE must be "database" or "mock" (got "${source}").`,
    );
  }
  return source;
}

function createService(source: "database" | "mock"): AvailabilityService {
  return source === "mock"
    ? createMockAvailabilityService()
    : createDatabaseAvailabilityService(getDb());
}
