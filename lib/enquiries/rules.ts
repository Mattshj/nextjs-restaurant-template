import { addYears } from "date-fns";

import {
  GUEST_EMAIL_MAX,
  GUEST_NAME_MAX,
  isPhoneNumber,
  parseIsoDate,
  parseLocationId,
  toIsoDate,
} from "@/lib/booking";
import type { Enquiry, EnquiryStatus } from "@/lib/types";

/** Rules and messages for private dining enquiries, shared by the form, the server and the staff page. */

/** The page guests enquire from, and where staff read what they send. */
export const PRIVATE_DINING_PATH = "/private-dining";
export const ENQUIRIES_PATH = "/host/enquiries";

/**
 * Group sizes the form accepts. The most is three digits, to catch typing
 * slips: it isn't what any room holds, which is for staff to say.
 */
export const ENQUIRY_PARTY_MIN = 2;
export const ENQUIRY_PARTY_MAX = 999;

/** How many years ahead an event can be. */
export const ENQUIRY_YEARS_AHEAD = 2;

/** Longest values accepted (the `enquiries_*` checks in lib/db/schema.ts). */
export const ENQUIRY_PHONE_MAX = 30;
export const ENQUIRY_BUDGET_MAX = 100;
export const ENQUIRY_OCCASION_MAX = 100;
export const ENQUIRY_MESSAGE_MAX = 1000;

/**
 * Enquiries one client may send per window. Each emails the address typed
 * into the form, so this is also what stops a script flooding an inbox.
 */
export const ENQUIRIES_PER_WINDOW = 5;
export const ENQUIRY_WINDOW_MINUTES = 60;

/** The form's fields, in the order it shows them. */
export const ENQUIRY_FIELDS = [
  "date",
  "partySize",
  "locationId",
  "budget",
  "occasion",
  "message",
  "name",
  "email",
  "phone",
] as const;
export type EnquiryField = (typeof ENQUIRY_FIELDS)[number];

/** The form as typed. */
export type EnquiryFields = Record<EnquiryField, string>;

/** A message for each field that needs fixing; the rest are absent. */
export type EnquiryErrors = Partial<EnquiryFields>;

export const TOO_MANY_ENQUIRIES_MESSAGE =
  "You've sent several enquiries in the last hour. Please wait a while before sending another.";
export const ENQUIRY_FAILED_MESSAGE =
  "Something went wrong and we couldn't send your enquiry. Please try again.";

export const EVENT_DATE_PAST_MESSAGE = "That date has already passed.";
export const EVENT_DATE_TOO_FAR_MESSAGE = `Choose a date in the next ${ENQUIRY_YEARS_AHEAD} years.`;

/** Thrown when an event's date is past, or too far ahead, at the location. */
export class EventDateError extends Error {
  override name = "EventDateError";
}

/**
 * Why an event can't be on `date`, or `null` if it can.
 *
 * @param date - a valid `YYYY-MM-DD`.
 * @param today - today as `YYYY-MM-DD`: in the browser, the guest's; on
 *   the server, the location's, which is the one that counts.
 */
export function eventDateError(date: string, today: string): string | null {
  // ISO dates compare correctly as strings.
  if (date < today) return EVENT_DATE_PAST_MESSAGE;
  const start = parseIsoDate(today);
  if (start && date > toIsoDate(addYears(start, ENQUIRY_YEARS_AHEAD))) {
    return EVENT_DATE_TOO_FAR_MESSAGE;
  }
  return null;
}

/** One line of text: trimmed, with any run of whitespace as one space. */
function oneLine(value: string): string {
  return withoutNulls(value).trim().replace(/\s+/g, " ");
}

/**
 * Text as typed over several lines: trimmed, with the line endings a
 * posted form uses (`\r\n`) as `\n`, so they don't count twice.
 */
function multiline(value: string): string {
  return withoutNulls(value).replace(/\r\n?/g, "\n").trim();
}

/** PostgreSQL can't store a null character in text. */
function withoutNulls(value: string): string {
  return value.replaceAll("\0", "");
}

/**
 * Checks an enquiry, in the form and again on the server. The date, group
 * size, location, name and email are needed to reply with anything
 * useful; the rest is optional.
 *
 * @param fields - untrusted text.
 * @param today - today as `YYYY-MM-DD`, to refuse a past date early. The
 *   server leaves it out, and checks the date against the location's
 *   own day when it saves (`createEnquiry`).
 * @returns the enquiry, tidied, or a message for each field to fix.
 */
export function validateEnquiry(
  fields: EnquiryFields,
  today?: string,
):
  | { enquiry: Enquiry; errors?: undefined }
  | { enquiry?: undefined; errors: EnquiryErrors } {
  const errors: EnquiryErrors = {};

  const date = fields.date.trim();
  if (!date) {
    errors.date = "Choose a date. A best guess is fine.";
  } else if (!parseIsoDate(date)) {
    errors.date = "Enter a real date.";
  } else if (today) {
    const problem = eventDateError(date, today);
    if (problem) errors.date = problem;
  }

  const size = fields.partySize.trim();
  const partySize = /^\d{1,3}$/.test(size) ? Number(size) : NaN;
  if (!size) {
    errors.partySize = "Enter roughly how many guests.";
  } else if (!(partySize >= ENQUIRY_PARTY_MIN)) {
    errors.partySize = `Enter a whole number from ${ENQUIRY_PARTY_MIN} to ${ENQUIRY_PARTY_MAX}.`;
  }

  const locationId = parseLocationId(fields.locationId);
  if (!locationId) errors.locationId = "Choose a location.";

  const budget = oneLine(fields.budget);
  if (budget.length > ENQUIRY_BUDGET_MAX) {
    errors.budget = `Keep your budget to ${ENQUIRY_BUDGET_MAX} characters.`;
  }
  const occasion = oneLine(fields.occasion);
  if (occasion.length > ENQUIRY_OCCASION_MAX) {
    errors.occasion = `Keep the occasion to ${ENQUIRY_OCCASION_MAX} characters.`;
  }
  const message = multiline(fields.message);
  if (message.length > ENQUIRY_MESSAGE_MAX) {
    errors.message = `Keep your message to ${ENQUIRY_MESSAGE_MAX} characters. It has ${message.length}.`;
  }

  const name = oneLine(fields.name);
  if (!name) {
    errors.name = "Enter your name.";
  } else if (name.length > GUEST_NAME_MAX) {
    errors.name = `Use ${GUEST_NAME_MAX} characters or fewer.`;
  }

  // As for a booking: only sending a message proves an address works.
  const email = withoutNulls(fields.email).trim();
  if (!email) {
    errors.email = "Enter your email address, so we can reply.";
  } else if (
    email.length > GUEST_EMAIL_MAX ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    errors.email = "Enter an email address like name@example.com.";
  }

  const phone = oneLine(fields.phone);
  if (phone && (phone.length > ENQUIRY_PHONE_MAX || !isPhoneNumber(phone))) {
    errors.phone = "Enter a phone number with 7 to 15 digits, or leave it out.";
  }

  if (!locationId || Object.keys(errors).length > 0) return { errors };
  return {
    enquiry: {
      name,
      email,
      phone: phone || null,
      locationId,
      date,
      partySize,
      budget: budget || null,
      occasion: occasion || null,
      message: message || null,
    },
  };
}

/** Every status, in the order an enquiry usually moves through them. */
export const ENQUIRY_STATUSES = [
  "new",
  "contacted",
  "confirmed",
  "closed",
] as const satisfies readonly EnquiryStatus[];

/** How each status reads to staff, and the button that moves to it. */
export const ENQUIRY_STATUS_LABELS: Record<
  EnquiryStatus,
  { label: string; action: string }
> = {
  /** Nobody has replied yet. */
  new: { label: "New", action: "Mark new" },
  /** Someone has written back. */
  contacted: { label: "Contacted", action: "Mark contacted" },
  /** The event is going ahead. */
  confirmed: { label: "Confirmed", action: "Mark confirmed" },
  /** Nothing more to do: it isn't going ahead, or wasn't a real enquiry. */
  closed: { label: "Closed", action: "Close" },
};

/** Narrows untrusted input (`?status=`, a button's value) to a status, or `null`. */
export function parseEnquiryStatus(value: unknown): EnquiryStatus | null {
  return ENQUIRY_STATUSES.find((status) => status === value) ?? null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Narrows untrusted input (a form's hidden field) to an enquiry's id, or `null`. */
export function parseEnquiryId(value: unknown): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value)
    ? value.toLowerCase()
    : null;
}

/** Enquiries per page of the staff list. */
export const ENQUIRIES_PAGE_SIZE = 25;

/**
 * Where a page of the staff list starts: after this enquiry. Whether it
 * was new when it was listed is part of the key, because new ones come
 * first: marking it since then mustn't move where the next page starts.
 */
export type EnquiryCursor = { isNew: boolean; id: string };

/** A cursor for the URL, e.g. `new_<uuid>`. */
export function formatEnquiryCursor({ isNew, id }: EnquiryCursor): string {
  return `${isNew ? "new" : "old"}_${id}`;
}

/** Narrows untrusted input (`?cursor=`) to a cursor; `null` means the first page. */
export function parseEnquiryCursor(value: unknown): EnquiryCursor | null {
  if (typeof value !== "string") return null;
  const match = /^(new|old)_(.+)$/.exec(value);
  const id = match ? parseEnquiryId(match[2]) : null;
  return match && id ? { isNew: match[1] === "new", id } : null;
}

/** The staff list, for one status or (without one) all of them. */
export function enquiriesHref({
  status,
  cursor,
}: { status?: EnquiryStatus | null; cursor?: string } = {}): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (cursor) params.set("cursor", cursor);
  const search = params.toString();
  return search ? `${ENQUIRIES_PATH}?${search}` : ENQUIRIES_PATH;
}

/** Thrown when a staff change to an enquiry can't be made; the message says why. */
export class EnquiryActionError extends Error {
  override name = "EnquiryActionError";
}

export const ENQUIRY_CHANGED_MESSAGE =
  "Someone has just changed that enquiry. The page now shows the latest.";
export const ENQUIRY_NOT_FOUND_MESSAGE =
  "That change couldn't be made. Reload the page and try again.";
