import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";

import type { Database } from "@/lib/db/client";
import { enqueueAccountEmail } from "@/lib/db/outbox";
import {
  guestAccounts,
  guests,
  guestSessions,
  guestVerifications,
} from "@/lib/db/schema";
import { siteLink } from "@/lib/email/site-link";

import {
  GUEST_COOKIE_PREFIX,
  GUEST_PASSWORD_MAX,
  GUEST_PASSWORD_MIN,
  GUEST_SESSION_DAYS,
  VERIFICATION_LINK_HOURS,
} from "./rules";

type GuestAuthOptions = {
  /** Origin the site is served from, e.g. `https://hearthwick.example`. */
  baseURL: string;
  /** The site's base URL (`SITE_URL`), for the links in emails. */
  siteUrl: URL;
  /** Signs session cookies. Unset: Better Auth reads `BETTER_AUTH_SECRET`. */
  secret?: string;
  /**
   * Set cookies through `next/headers`, so Server Actions can sign in and
   * out. Off for scripts and tests, which run outside a request.
   */
  nextCookies?: boolean;
};

/** The link in a verification email: the page that confirms on a click. */
export function verificationLink(siteUrl: URL, token: string): string {
  return `${siteLink(siteUrl, "verify-email")}?token=${encodeURIComponent(token)}`;
}

/**
 * Guest authentication: a second Better Auth instance, separate from
 * staff's (lib/auth), on its own tables and cookie. Used as a library, like
 * staff's: the Server Actions in features/account call `auth.api`, and no
 * HTTP route is mounted.
 *
 * - Email and password, with sign-up open. A new account must confirm its
 *   email before it can sign in, and isn't signed in until then.
 * - Emails are queued in the outbox, never sent from the request: a
 *   verification link to `/verify-email`, whose page confirms on a button
 *   press, or "you already have an account" when someone signs up with an
 *   email that has one. Sign-up answers the same either way. Better Auth
 *   runs these after sign-up's own work and only logs a failure, so a
 *   guest whose email wasn't queued asks for a new link.
 * - Database sessions in `guest_sessions` under the `hw-guest` cookie,
 *   for 30 days, extended at most daily. No cookie cache, so signing out
 *   or a password reset ends a session at once.
 * - IP addresses aren't recorded, and Better Auth's own rate limiter is
 *   off: the actions limit attempts per client with the app's
 *   `RateLimiter`.
 *
 * @param db - Drizzle client: the app's shared one, a script's or a test's.
 */
export function createGuestAuth(
  db: Database,
  {
    baseURL,
    siteUrl,
    secret,
    nextCookies: withNextCookies = false,
  }: GuestAuthOptions,
) {
  return betterAuth({
    appName: "Hearthwick",
    baseURL,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: guests,
        session: guestSessions,
        account: guestAccounts,
        verification: guestVerifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: GUEST_PASSWORD_MIN,
      maxPasswordLength: GUEST_PASSWORD_MAX,
      async onExistingUserSignUp({ user }) {
        await enqueueAccountEmail(db, {
          kind: "account_exists",
          recipient: user.email,
          details: { name: user.name, url: null },
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Sign-in asks for a new link itself, under the app's rate limit.
      sendOnSignIn: false,
      autoSignInAfterVerification: true,
      expiresIn: VERIFICATION_LINK_HOURS * 60 * 60,
      async sendVerificationEmail({ user, token }) {
        await enqueueAccountEmail(db, {
          kind: "account_verification",
          recipient: user.email,
          details: { name: user.name, url: verificationLink(siteUrl, token) },
        });
      },
    },
    user: {
      additionalFields: {
        phone: { type: "string", required: false, input: false },
      },
    },
    session: {
      expiresIn: GUEST_SESSION_DAYS * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
    },
    advanced: {
      cookiePrefix: GUEST_COOKIE_PREFIX,
      database: { generateId: "uuid" },
      ipAddress: { disableIpTracking: true },
    },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    // Better Auth's info lines name the email of a duplicate sign-up, and
    // guests' email addresses must never reach the logs.
    logger: { level: "warn" },
    plugins: withNextCookies ? [nextCookies()] : [],
  });
}

export type GuestAuth = ReturnType<typeof createGuestAuth>;
