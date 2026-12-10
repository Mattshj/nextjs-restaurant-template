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

/** An English ordinal, e.g. 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** Tags a host should act on before seating the guest. */
const ALERT_TAGS: readonly GuestTag[] = [
  "do_not_book",
  "allergy",
  "accessibility",
];

/** A badge on the day sheet; `alert` ones need a host's attention. */
export type GuestBadge = { label: string; tone: "alert" | "warning" | "info" };

/**
 * What the day sheet says about a guest beside their name: their tags
 * (those to act on first), which visit this is, and past no-shows.
 *
 * @param guest - from their profile: tags, and bookings before this one
 *   that were seated or no-shows.
 */
export function guestBadges(guest: {
  tags: readonly GuestTag[];
  visitsBefore: number;
  noShowsBefore: number;
}): GuestBadge[] {
  const alerts = guest.tags.filter((tag) => ALERT_TAGS.includes(tag));
  const others = guest.tags.filter((tag) => !ALERT_TAGS.includes(tag));
  const badges: GuestBadge[] = [
    ...alerts.map((tag) => ({
      label: GUEST_TAG_LABELS[tag],
      tone: "alert" as const,
    })),
    ...others.map((tag) => ({
      label: GUEST_TAG_LABELS[tag],
      tone: "info" as const,
    })),
    {
      label:
        guest.visitsBefore === 0
          ? "First visit"
          : `${ordinal(guest.visitsBefore + 1)} visit`,
      tone: "info",
    },
  ];
  if (guest.noShowsBefore > 0) {
    badges.push({
      label: `${guest.noShowsBefore} past ${guest.noShowsBefore === 1 ? "no-show" : "no-shows"}`,
      tone: "warning",
    });
  }
  return badges;
}
