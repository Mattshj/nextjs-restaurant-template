import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";

import type { Database } from "@/lib/db/client";
import {
  authVerifications,
  staff,
  staffAccounts,
  staffSessions,
} from "@/lib/db/schema";

import {
  STAFF_PASSWORD_MAX,
  STAFF_PASSWORD_MIN,
  STAFF_SESSION_HOURS,
} from "./rules";

type StaffAuthOptions = {
  /** Origin the site is served from, e.g. `https://hearthwick.example`. */
  baseURL: string;
  /** Signs session cookies. Unset: Better Auth reads `BETTER_AUTH_SECRET`. */
  secret?: string;
  /**
   * Set cookies through `next/headers`, so Server Actions can sign in and
   * out. Off for scripts and tests, which run outside a request.
   */
  nextCookies?: boolean;
};

/**
 * Staff authentication with Better Auth, used as a library: sign-in and
 * sign-out are Server Actions (features/staff/actions.ts) calling
 * `auth.api`, and its HTTP API is not mounted, so there is no public
 * sign-up or other endpoint to defend. Accounts are created with
 * `pnpm staff:create`.
 *
 * - Email and password; scrypt hashes in `staff_accounts`.
 * - Database sessions in `staff_sessions`, so deleting a row signs that
 *   browser out at once. No cookie cache, so a revoked session never
 *   lingers.
 * - IP addresses aren't recorded, and Better Auth's own rate limiter is
 *   off: the sign-in action limits attempts per client with the app's
 *   `RateLimiter`, like the booking actions.
 *
 * @param db - Drizzle client: the app's shared one, a script's or a test's.
 */
export function createStaffAuth(
  db: Database,
  { baseURL, secret, nextCookies: withNextCookies = false }: StaffAuthOptions,
) {
  return betterAuth({
    appName: "Hearthwick",
    baseURL,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: staff,
        session: staffSessions,
        account: staffAccounts,
        verification: authVerifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: STAFF_PASSWORD_MIN,
      maxPasswordLength: STAFF_PASSWORD_MAX,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: true, input: false },
      },
    },
    session: {
      expiresIn: STAFF_SESSION_HOURS * 60 * 60,
      // Extends an active session at most once an hour.
      updateAge: 60 * 60,
    },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { disableIpTracking: true },
    },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    plugins: withNextCookies ? [nextCookies()] : [],
  });
}

export type StaffAuth = ReturnType<typeof createStaffAuth>;
