import "server-only";

import {
  HOLD_ATTEMPTS_PER_WINDOW,
  HOLD_ATTEMPT_WINDOW_MINUTES,
  MANAGE_ATTEMPTS_PER_WINDOW,
  MANAGE_ATTEMPT_WINDOW_MINUTES,
} from "@/lib/booking";
import {
  SIGN_IN_ATTEMPTS_PER_WINDOW,
  SIGN_IN_ATTEMPT_WINDOW_MINUTES,
} from "@/lib/auth/rules";
import { getDb } from "@/lib/db";
import { createDatabaseBookingService } from "@/lib/db/bookings";
import { createDatabaseRateLimiter } from "@/lib/db/rate-limit";
import { createMockBookingService } from "@/lib/mock/bookings";
import { createMemoryRateLimiter } from "@/lib/mock/rate-limit";
import type { BookingService, RateLimiter } from "@/lib/types";

let service: BookingService | undefined;

/**
 * The booking service behind the booking and manage-booking Server Actions, and the single
 * place that picks it (see docs/architecture/c4.md):
 *
 * - `BOOKING_SERVICE=database` (the default): PostgreSQL via `DATABASE_URL`.
 * - `BOOKING_SERVICE=mock`: the in-memory mock, for demos and end-to-end
 *   tests without a database. Its holds live in this server process only.
 *
 * Created on first use, so building and prerendering never need a database.
 *
 * @throws if `BOOKING_SERVICE` has another value, or the database
 *   source is chosen without `DATABASE_URL`.
 */
export function getBookingService(): BookingService {
  service ??= createService(bookingServiceChoice());
  return service;
}

const rateLimiters = new Map<string, RateLimiter>();

/**
 * Limits hold attempts per client ({@link HOLD_ATTEMPTS_PER_WINDOW} per
 * {@link HOLD_ATTEMPT_WINDOW_MINUTES} minutes).
 */
export function getHoldRateLimiter(): RateLimiter {
  return rateLimiter(
    "hold",
    HOLD_ATTEMPTS_PER_WINDOW,
    HOLD_ATTEMPT_WINDOW_MINUTES,
  );
}

/**
 * Limits manage-booking requests per client ({@link MANAGE_ATTEMPTS_PER_WINDOW}
 * per {@link MANAGE_ATTEMPT_WINDOW_MINUTES} minutes), so references can't
 * be guessed.
 */
export function getManageRateLimiter(): RateLimiter {
  return rateLimiter(
    "manage",
    MANAGE_ATTEMPTS_PER_WINDOW,
    MANAGE_ATTEMPT_WINDOW_MINUTES,
  );
}

/**
 * Limits staff sign-in attempts per client ({@link SIGN_IN_ATTEMPTS_PER_WINDOW}
 * per {@link SIGN_IN_ATTEMPT_WINDOW_MINUTES} minutes), so passwords can't be
 * guessed at speed.
 */
export function getSignInRateLimiter(): RateLimiter {
  return rateLimiter(
    "sign-in",
    SIGN_IN_ATTEMPTS_PER_WINDOW,
    SIGN_IN_ATTEMPT_WINDOW_MINUTES,
  );
}

/**
 * A named rate limiter, stored with the booking service: in
 * PostgreSQL, shared by every server instance, or in memory with the mock.
 */
function rateLimiter(name: string, limit: number, windowMinutes: number) {
  let limiter = rateLimiters.get(name);
  if (!limiter) {
    limiter =
      bookingServiceChoice() === "mock"
        ? createMemoryRateLimiter({ limit, windowMinutes })
        : createDatabaseRateLimiter(getDb(), { name, limit, windowMinutes });
    rateLimiters.set(name, limiter);
  }
  return limiter;
}

/** @throws if `BOOKING_SERVICE` is set to anything else. */
function bookingServiceChoice(): "database" | "mock" {
  const source = process.env.BOOKING_SERVICE ?? "database";
  if (source !== "database" && source !== "mock") {
    throw new Error(
      `BOOKING_SERVICE must be "database" or "mock" (got "${source}").`,
    );
  }
  return source;
}

function createService(source: "database" | "mock"): BookingService {
  return source === "mock"
    ? createMockBookingService()
    : createDatabaseBookingService(getDb());
}
