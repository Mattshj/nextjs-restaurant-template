import "server-only";

import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { findGuestProfile } from "@/lib/db/guest-profiles";
import type { GuestProfile } from "@/lib/types";

import { parseGuestProfileId } from "./rules";

/*
 * The staff data access layer for the CRM. Each function checks the
 * session itself before it reads anything, whoever calls it.
 */

/**
 * A guest's profile, for the staff profile page.
 *
 * @param id - untrusted: from the page's URL.
 * @returns `null` if it isn't a profile's id.
 */
export async function getGuestProfile(
  id: unknown,
): Promise<GuestProfile | null> {
  await requireStaff();
  const profileId = parseGuestProfileId(id);
  if (!profileId) return null;
  return findGuestProfile(getDb(), profileId);
}
