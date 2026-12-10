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
 * A guest's tags as badges: those a host should act on first, as alerts,
 * then the rest, each group in display order.
 */
export function tagBadges(tags: readonly GuestTag[]): GuestBadge[] {
  return [
    ...tags
      .filter((tag) => ALERT_TAGS.includes(tag))
      .map((tag) => ({ label: GUEST_TAG_LABELS[tag], tone: "alert" as const })),
    ...tags
      .filter((tag) => !ALERT_TAGS.includes(tag))
      .map((tag) => ({ label: GUEST_TAG_LABELS[tag], tone: "info" as const })),
  ];
}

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
  const badges: GuestBadge[] = [
    ...tagBadges(guest.tags),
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

/** Where staff find guests. */
export const GUEST_DIRECTORY_PATH = "/host/guests";

/** Guests per page of the directory. */
export const GUEST_DIRECTORY_PAGE_SIZE = 25;

/** The longest search, in characters; anything longer is cut. */
export const GUEST_QUERY_MAX = 100;

/**
 * Digits a search needs before it's matched against phone numbers too, so
 * "4" doesn't find every guest with a 4 in their number.
 */
export const PHONE_SEARCH_MIN_DIGITS = 3;

/**
 * Narrows untrusted input (`?q=`) to a search: trimmed, inner spaces
 * collapsed and cut to {@link GUEST_QUERY_MAX} characters. Empty is "every
 * guest".
 */
export function parseGuestQuery(value: unknown): string {
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string"
    ? text.trim().replace(/\s+/g, " ").slice(0, GUEST_QUERY_MAX)
    : "";
}

/**
 * Where a page of the directory starts: after the guest with this sort key
 * (their last visit, or `0001-01-01` if they haven't visited) and id.
 */
export type GuestCursor = { lastVisit: string; id: string };

/** A cursor for the URL, e.g. `2026-11-02_<uuid>`. */
export function formatGuestCursor({ lastVisit, id }: GuestCursor): string {
  return `${lastVisit}_${id}`;
}

/**
 * Narrows untrusted input (`?cursor=`) to a cursor.
 *
 * @returns `null` if it isn't one, which means the first page.
 */
export function parseGuestCursor(value: unknown): GuestCursor | null {
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})_(.+)$/.exec(text);
  const id = match ? parseCrmId(match[2]) : null;
  return match && id ? { lastVisit: match[1], id } : null;
}

/** The directory for a search, from its first page or from a cursor. */
export function guestDirectoryHref({
  query = "",
  cursor,
}: { query?: string; cursor?: string } = {}): string {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (cursor) params.set("cursor", cursor);
  const search = params.toString();
  return search ? `${GUEST_DIRECTORY_PATH}?${search}` : GUEST_DIRECTORY_PATH;
}

/**
 * A search as a pattern for `ILIKE '%…%'`, with `%`, `_` and `\` matched
 * as themselves.
 */
export function containsPattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
