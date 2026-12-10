import { betterAuth } from "better-auth";
import { eq } from "drizzle-orm";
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
  PASSWORD_RESET_LINK_MINUTES,
  VERIFICATION_LINK_HOURS,
  type GuestPreferences,
  type GuestProfile,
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

/** The link in a password reset email: the page that sets a new one. */
export function resetPasswordLink(siteUrl: URL, token: string): string {
  return `${siteLink(siteUrl, "reset-password")}?token=${encodeURIComponent(token)}`;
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
 * - A forgotten password is reset with a link to `/reset-password`, queued
 *   in the outbox, that works once for 30 minutes. Resetting ends every
 *   session, and confirms the email of an account that hadn't been: only
 *   the address's owner gets the link.
 * - Deleting an account removes the guest, their sessions and credentials,
 *   but not their bookings, which have no link to the account.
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
      resetPasswordTokenExpiresIn: PASSWORD_RESET_LINK_MINUTES * 60,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, token }) {
        await enqueueAccountEmail(db, {
          kind: "password_reset",
          recipient: user.email,
          details: { name: user.name, url: resetPasswordLink(siteUrl, token) },
        });
      },
      async onPasswordReset({ user }) {
        // The link went to this address, which proves it as well as the
        // verification link would; otherwise the guest couldn't sign in
        // with the password they just chose.
        if (!user.emailVerified) {
          await db
            .update(guests)
            .set({ emailVerified: true, updatedAt: new Date() })
            .where(eq(guests.id, user.id));
        }
      },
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
        // Set through updateGuestProfile, never from sign-up's input.
        phone: { type: "string", required: false, input: false },
        // Preferences, set through updateGuestPreferences only.
        reminderEmails: {
          type: "boolean",
          required: false,
          input: false,
          defaultValue: true,
        },
        defaultPartySize: { type: "number", required: false, input: false },
        favouriteLocationId: {
          type: "string",
          required: false,
          input: false,
        },
      },
      // Called with the password only (see deleteAccountAction): without
      // one, Better Auth deletes on a recent session alone.
      deleteUser: { enabled: true },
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

/**
 * The email of the guest a password reset token belongs to, while it is
 * unused and unexpired, so the guest can be signed in once it is used.
 * Better Auth keeps the token as a verification row named
 * `reset-password:<token>`, an internal detail: an integration test holds
 * it to that, so an upgrade that changes it (hashing identifiers, say)
 * fails that test before it can break signing in after a reset.
 */
export async function emailForResetToken(
  auth: GuestAuth,
  token: string,
): Promise<string | null> {
  const { internalAdapter } = await auth.$context;
  const verification = await internalAdapter.findVerificationValue(
    `reset-password:${token}`,
  );
  if (!verification || verification.expiresAt < new Date()) return null;
  const guest = await internalAdapter.findUserById(verification.value);
  return guest?.email ?? null;
}

/**
 * Saves a guest's preferences. Only ever called with the signed-in
 * guest's own id; the `guests` checks and the location foreign key back
 * up the form's choices.
 */
export async function updateGuestPreferences(
  db: Database,
  guestId: string,
  preferences: GuestPreferences,
): Promise<void> {
  await db
    .update(guests)
    .set({ ...preferences, updatedAt: new Date() })
    .where(eq(guests.id, guestId));
}

/**
 * Saves a guest's name and phone. Only ever called with the signed-in
 * guest's own id; the `guests` checks back up the form's limits.
 */
export async function updateGuestProfile(
  db: Database,
  guestId: string,
  { name, phone }: GuestProfile,
): Promise<void> {
  await db
    .update(guests)
    .set({ name, phone, updatedAt: new Date() })
    .where(eq(guests.id, guestId));
}
