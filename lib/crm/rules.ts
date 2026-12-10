/** Rules for the CRM: what staff see about guests. */

/** How many of a guest's bookings their profile lists, newest first. */
export const GUEST_PROFILE_BOOKINGS = 50;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Narrows untrusted input (the profile page's URL, or a form's hidden
 * field) to a row id: a guest profile's or a note's.
 *
 * @returns the id in lower case, or `null` if it isn't a UUID.
 */
export function parseCrmId(value: unknown): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value)
    ? value.toLowerCase()
    : null;
}

/** {@link parseCrmId}, for a guest profile's id. */
export const parseGuestProfileId = parseCrmId;

/** The staff page for a guest's profile. */
export function guestProfileHref(id: string): string {
  return `/host/guests/${id}`;
}

/** What staff can tag a guest with, in display order. */
export const GUEST_TAGS = [
  "vip",
  "regular",
  "allergy",
  "accessibility",
  "do_not_book",
] as const;
export type GuestTag = (typeof GUEST_TAGS)[number];

/** How each tag reads on a profile, e.g. "VIP". */
export const GUEST_TAG_LABELS: Record<GuestTag, string> = {
  vip: "VIP",
  regular: "Regular",
  allergy: "Allergy",
  accessibility: "Accessibility needs",
  do_not_book: "Do not book",
};

/** Narrows untrusted input (a tag button's value) to a tag, or `null`. */
export function parseGuestTag(value: unknown): GuestTag | null {
  return GUEST_TAGS.find((tag) => tag === value) ?? null;
}

/** The longest note, in characters (the `guest_notes_body_length` check). */
export const NOTE_MAX = 1000;

/** How long a note's author can delete it after adding it. */
export const NOTE_DELETE_MINUTES = 15;

/** Thrown when a CRM action can't be done; the message says why. */
export class CrmActionError extends Error {
  override name = "CrmActionError";
}

export const NOTE_EMPTY_MESSAGE = "Write a note first.";
export const NOTE_TOO_LONG_MESSAGE = `Keep notes to ${NOTE_MAX} characters.`;
export const NOTE_NOT_DELETABLE_MESSAGE = `Only the person who added a note can delete it, within ${NOTE_DELETE_MINUTES} minutes.`;
export const GUEST_NOT_FOUND_MESSAGE =
  "That guest's profile no longer exists. Reload the page.";

/**
 * Checks a note as typed.
 *
 * @returns the note, trimmed, or why it can't be saved.
 */
export function validateNoteBody(
  value: unknown,
): { body: string; error?: undefined } | { error: string } {
  const body = typeof value === "string" ? value.trim() : "";
  if (!body) return { error: NOTE_EMPTY_MESSAGE };
  if (body.length > NOTE_MAX) return { error: NOTE_TOO_LONG_MESSAGE };
  return { body };
}
