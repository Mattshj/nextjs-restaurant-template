import "server-only";

import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { parseLocationId, parsePartySize } from "@/lib/booking";
import { getDb } from "@/lib/db";
import { getSiteUrl } from "@/lib/seo";
import { getBookingService } from "@/lib/services";
import type { GuestStats, ManagedBooking } from "@/lib/types";

import { createGuestAuth, type GuestAuth } from "./config";
import {
  GUEST_COOKIE_PREFIX,
  GUEST_SIGN_IN_PATH,
  VERIFY_EMAIL_PATH,
  type GuestPreferences,
} from "./rules";

/** A signed-in guest, as the app sees them. */
export type Guest = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** Optional, and only ever set from the account settings. */
  phone: string | null;
  /** When the account was made. */
  createdAt: Date;
  preferences: GuestPreferences;
};

let auth: GuestAuth | undefined;

/**
 * The app's guest authentication, created on first use, so building and
 * prerendering never need a database or a secret.
 *
 * Served from `BETTER_AUTH_URL`, or `SITE_URL` when unset; signs cookies
 * with `BETTER_AUTH_SECRET`, as staff's does. Its links use `SITE_URL`.
 */
export function getGuestAuth(): GuestAuth {
  const siteUrl = getSiteUrl();
  auth ??= createGuestAuth(getDb(), {
    baseURL: process.env.BETTER_AUTH_URL ?? siteUrl.origin,
    siteUrl,
    nextCookies: true,
  });
  return auth;
}

/**
 * The signed-in guest, or `null`. The data access layer for guest pages:
 * reads the `hw-guest` session cookie and checks the session in the
 * database, once per request. Reads the request, so call it inside
 * `<Suspense>`.
 */
export const getCurrentGuest = cache(async (): Promise<Guest | null> => {
  // Request first: prerendering stops here, before the database is needed.
  const requestHeaders = await headers();
  // Most visitors have no account: skip the database for them.
  if (
    !getSessionCookie(requestHeaders, { cookiePrefix: GUEST_COOKIE_PREFIX })
  ) {
    return null;
  }
  const session = await getGuestAuth().api.getSession({
    headers: requestHeaders,
  });
  if (!session) return null;
  const { id, name, email, emailVerified, phone, createdAt } = session.user;
  return {
    id,
    name,
    email,
    emailVerified,
    phone: phone ?? null,
    createdAt,
    preferences: {
      reminderEmails: session.user.reminderEmails ?? true,
      defaultPartySize: parsePartySize(session.user.defaultPartySize),
      favouriteLocationId: parseLocationId(session.user.favouriteLocationId),
    },
  };
});

/**
 * The signed-in guest with a confirmed email; sends anyone else to sign in
 * or to confirm their email. Every guest page and Server Action checks
 * this itself: the proxy's redirect is only a shortcut.
 */
export async function requireGuest(): Promise<Guest> {
  const guest = await getCurrentGuest();
  if (!guest) redirect(GUEST_SIGN_IN_PATH);
  // Unverified guests can't sign in, so this only guards against a change.
  if (!guest.emailVerified) redirect(VERIFY_EMAIL_PATH);
  return guest;
}

/**
 * The signed-in guest and their bookings: every confirmed or cancelled
 * booking made with their verified email, upcoming first. The email comes
 * from the session only.
 */
export async function getMyBookings(): Promise<{
  guest: Guest;
  bookings: ManagedBooking[];
}> {
  const guest = await requireGuest();
  const bookings = await getBookingService().listBookingsForEmail(guest.email);
  return { guest, bookings };
}

/**
 * Everything the account page shows: the signed-in guest, their bookings
 * (as {@link getMyBookings}) and the counts at a glance, all for their
 * verified email, from the session only.
 */
export async function getAccountOverview(): Promise<{
  guest: Guest;
  bookings: ManagedBooking[];
  stats: GuestStats;
}> {
  // Checked once per request: getMyBookings reuses this session.
  const guest = await requireGuest();
  const [{ bookings }, stats] = await Promise.all([
    getMyBookings(),
    getBookingService().getGuestStats(guest.email),
  ]);
  return { guest, bookings, stats };
}
