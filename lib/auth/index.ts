import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { getDb } from "@/lib/db";
import type { StaffRole } from "@/lib/db/schema";
import { getSiteUrl } from "@/lib/seo";

import { createStaffAuth, type StaffAuth } from "./config";
import {
  MANAGERS_ONLY_MESSAGE,
  ManagersOnlyError,
  STAFF_SIGN_IN_PATH,
} from "./rules";
import type { StaffMember } from "./staff-accounts";

let auth: StaffAuth | undefined;

/**
 * The app's staff authentication, created on first use, so building and
 * prerendering never need a database or a secret.
 *
 * Served from `BETTER_AUTH_URL`, or `SITE_URL` when unset; signs cookies
 * with `BETTER_AUTH_SECRET`.
 */
export function getAuth(): StaffAuth {
  auth ??= createStaffAuth(getDb(), {
    baseURL: process.env.BETTER_AUTH_URL ?? getSiteUrl().origin,
    nextCookies: true,
  });
  return auth;
}

/**
 * The signed-in member of staff, or `null`. The data access layer for
 * staff pages: reads the session cookie and checks the session in the
 * database, once per request. Reads the request, so call it inside
 * `<Suspense>`.
 */
export const getCurrentStaff = cache(async (): Promise<StaffMember | null> => {
  // Request first: prerendering stops here, before the database is needed.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { id, name, email, role } = session.user;
  return { id, name, email, role: role as StaffRole };
});

/**
 * The signed-in member of staff; sends anyone else to the sign-in page.
 * Every staff page and Server Action checks this itself: the proxy's
 * redirect is only a shortcut.
 */
export async function requireStaff(): Promise<StaffMember> {
  const member = await getCurrentStaff();
  if (!member) redirect(STAFF_SIGN_IN_PATH);
  return member;
}

/**
 * The signed-in manager. Anyone signed out is sent to sign in, as by
 * {@link requireStaff}; a host gets {@link ManagersOnlyError}, not a
 * redirect, since signing in again wouldn't help. Every manager-only data
 * function and Server Action calls this itself; pages check
 * `member.role` first, to show a "Managers only" page instead.
 *
 * @throws {ManagersOnlyError} for a signed-in host.
 */
export async function requireManager(): Promise<StaffMember> {
  const member = await requireStaff();
  if (member.role !== "manager") {
    throw new ManagersOnlyError(MANAGERS_ONLY_MESSAGE);
  }
  return member;
}
