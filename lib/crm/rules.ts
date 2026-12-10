/** Rules for the CRM: what staff see about guests. */

/** How many of a guest's bookings their profile lists, newest first. */
export const GUEST_PROFILE_BOOKINGS = 50;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Narrows untrusted input (the profile page's URL) to a guest profile id.
 *
 * @returns the id in lower case, or `null` if it isn't a UUID.
 */
export function parseGuestProfileId(value: unknown): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value)
    ? value.toLowerCase()
    : null;
}

/** The staff page for a guest's profile. */
export function guestProfileHref(id: string): string {
  return `/host/guests/${id}`;
}
