import { addDays, format, isValid, parse } from "date-fns";

import { locations } from "@/lib/data/locations";
import type {
  AvailabilityRequest,
  BookingChange,
  BookingLookup,
  GuestDetails,
  GuestDetailsErrors,
  HoldRequest,
  LocationId,
  ManagedBooking,
} from "@/lib/types";

/** Smallest and largest party the online booking accepts; larger groups use private dining. */
export const PARTY_SIZE_MIN = 1;
export const PARTY_SIZE_MAX = 12;

/** How long a chosen table is held while the guest completes the booking. */
export const HOLD_MINUTES = 10;

/**
 * Most live holds one client may have at once. Above 1 because the form
 * releases the previous hold without waiting, so quick clicks between times
 * briefly overlap. A client is an IP address, which a household, office or
 * mobile carrier may share, so this stays small but not 1.
 */
export const MAX_LIVE_HOLDS_PER_CLIENT = 3;

/**
 * Hold requests one client may make per window, held or not. Generous for
 * a guest comparing times; stops a script cycling hold and release.
 */
export const HOLD_ATTEMPTS_PER_WINDOW = 30;
export const HOLD_ATTEMPT_WINDOW_MINUTES = 10;

/** Start times offered each evening, matching the design reference. */
export const SERVICE_TIMES = [
  "17:30",
  "18:00",
  "18:45",
  "19:00",
  "19:30",
  "20:15",
  "21:00",
] as const;

/** Same-day bookings need this much notice, so the kitchen can prepare. */
export const SAME_DAY_LEAD_MINUTES = 30;

/** How many days ahead guests can book. */
export const BOOKING_WINDOW_DAYS = 60;

/** Location preselected when the URL doesn't name one. */
export const DEFAULT_LOCATION_ID: LocationId = "downtown";

/** Thrown when a booking request is invalid, e.g. a past date or too many guests. */
export class BookingRequestError extends Error {
  override name = "BookingRequestError";
}

/** Thrown when a slot was taken between showing it and holding it. */
export class SlotUnavailableError extends Error {
  override name = "SlotUnavailableError";
}

/**
 * Thrown when a client hits a hold limit: too many live holds
 * ({@link MAX_LIVE_HOLDS_PER_CLIENT}) or too many attempts
 * ({@link HOLD_ATTEMPTS_PER_WINDOW}).
 */
export class HoldLimitError extends Error {
  override name = "HoldLimitError";
}

export const TOO_MANY_LIVE_HOLDS_MESSAGE = `You already have ${MAX_LIVE_HOLDS_PER_CLIENT} tables on hold. Finish one of those bookings, or wait a few minutes for the holds to expire.`;

export const TOO_MANY_HOLD_ATTEMPTS_MESSAGE =
  "Too many attempts to hold a table. Please wait a few minutes and try again.";

/**
 * Narrows untrusted input (e.g. the `?location=` URL parameter) to a known
 * location id.
 *
 * @returns the id, or `null` if it doesn't match a location.
 */
export function parseLocationId(value: unknown): LocationId | null {
  return locations.find((location) => location.id === value)?.id ?? null;
}

/**
 * Narrows untrusted input (e.g. the `?party=` URL parameter) to a party
 * size the online booking accepts.
 *
 * @returns a whole number from {@link PARTY_SIZE_MIN} to
 *   {@link PARTY_SIZE_MAX}, or `null` for anything else.
 */
export function parsePartySize(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  const size = Number(text);
  return size >= PARTY_SIZE_MIN && size <= PARTY_SIZE_MAX ? size : null;
}

/**
 * Formats a date as `YYYY-MM-DD` in local time. `toISOString()` is not used
 * because it converts to UTC, which shifts the day for evening bookings in
 * timezones behind UTC.
 */
export function toIsoDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/** Parses a `YYYY-MM-DD` string as a local date, or returns `null` if invalid. */
export function parseIsoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = parse(value, "yyyy-MM-dd", new Date(0));
  return isValid(date) ? date : null;
}

/** Minutes since midnight for an `HH:mm` (or `HH:mm:ss`) time, e.g. `"19:30"` → `1170`. */
export function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Formats minutes since midnight as `HH:mm`, e.g. `1170` → `"19:30"`. */
export function minutesToTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * The wall-clock date and time at an instant in a timezone, e.g. what
 * "today" and "now" mean for a restaurant, whatever the server's own zone.
 *
 * @param timeZone - IANA name, e.g. `"Europe/London"`.
 * @returns `date` as `YYYY-MM-DD` and `minutes` since local midnight.
 * @throws {RangeError} if the timezone is unknown.
 */
export function zonedNow(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";

  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

/** Formats a 24-hour `HH:mm` time for display, e.g. `"19:00"` → `"7:00 pm"`. */
export function formatTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  const suffix = hours < 12 ? "am" : "pm";
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHours}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/**
 * How far a booking's day is from today, where the restaurant is: `"today"`,
 * `"tomorrow"`, `"in 3 days"`, or `"yesterday"`, `"3 days ago"`.
 *
 * Counts calendar days, not 24-hour spans, so a booking tomorrow evening is
 * "tomorrow" even late at night, and a clock change in between (a 23- or
 * 25-hour day) doesn't move the count.
 *
 * @param date - the booking's day, `YYYY-MM-DD` in `timeZone`.
 * @param timeZone - the location's IANA name, e.g. `"America/Toronto"`.
 * @throws {RangeError} if the timezone is unknown.
 */
export function relativeDay(date: string, now: Date, timeZone: string): string {
  const days = Math.round(
    (Date.parse(`${date}T00:00:00Z`) -
      Date.parse(`${zonedNow(now, timeZone).date}T00:00:00Z`)) /
      86_400_000,
  );
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 1 ? `in ${days} days` : `${-days} days ago`;
}

/** Formats a party size for display, e.g. `1` → `"1 guest"`, `4` → `"4 guests"`. */
export function formatPartySize(size: number): string {
  return `${size} ${size === 1 ? "guest" : "guests"}`;
}

/**
 * Checks a request against the booking rules. Services call this before
 * answering, because requests can be built from URL parameters or other
 * untrusted input.
 *
 * @param today - today's date as `YYYY-MM-DD`, injected so tests are deterministic.
 * @throws {BookingRequestError} for an unknown location, a party outside
 *   {@link PARTY_SIZE_MIN}–{@link PARTY_SIZE_MAX}, an invalid or past date,
 *   or a date beyond the booking window.
 */
export function assertValidRequest(
  request: AvailabilityRequest,
  today: string,
): void {
  if (!parseLocationId(request.locationId)) {
    throw new BookingRequestError(`Unknown location "${request.locationId}".`);
  }

  const { partySize } = request;
  if (
    !Number.isInteger(partySize) ||
    partySize < PARTY_SIZE_MIN ||
    partySize > PARTY_SIZE_MAX
  ) {
    throw new BookingRequestError(
      `Party size must be a whole number from ${PARTY_SIZE_MIN} to ${PARTY_SIZE_MAX}.`,
    );
  }

  const todayDate = parseIsoDate(today);
  if (!parseIsoDate(request.date) || !todayDate) {
    throw new BookingRequestError(`Invalid date "${request.date}".`);
  }
  // ISO dates compare correctly as strings.
  if (request.date < today) {
    throw new BookingRequestError("That date has already passed.");
  }
  if (request.date > toIsoDate(addDays(todayDate, BOOKING_WINDOW_DAYS))) {
    throw new BookingRequestError(
      `Bookings open ${BOOKING_WINDOW_DAYS} days ahead.`,
    );
  }
}

/**
 * {@link assertValidRequest} plus a check that the start time is a real
 * 24-hour `HH:mm` time.
 *
 * @throws {BookingRequestError} for any rule `assertValidRequest` enforces,
 *   or a malformed time such as `"7pm"` or `"25:00"`.
 */
export function assertValidHoldRequest(
  request: HoldRequest,
  today: string,
): void {
  assertValidRequest(request, today);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(request.time)) {
    throw new BookingRequestError(`Invalid time "${request.time}".`);
  }
}

/**
 * Turns untrusted input (e.g. a Server Action argument) into a search
 * request. Only checks types and copies known fields; call
 * {@link assertValidRequest} for the booking rules.
 *
 * @throws {BookingRequestError} if the input isn't an object with a known
 *   `locationId`, a string `date` and a numeric `partySize`.
 */
export function parseAvailabilityRequest(input: unknown): AvailabilityRequest {
  const fields = toRecord(input);
  const locationId = parseLocationId(fields.get("locationId"));
  const date = fields.get("date");
  const partySize = fields.get("partySize");
  if (
    !locationId ||
    typeof date !== "string" ||
    typeof partySize !== "number"
  ) {
    throw new BookingRequestError("Invalid booking request.");
  }
  return { locationId, date, partySize };
}

/**
 * {@link parseAvailabilityRequest} plus a string `time`. Call
 * {@link assertValidHoldRequest} for the booking rules.
 *
 * @throws {BookingRequestError} if any field is missing or has the wrong type.
 */
export function parseHoldRequest(input: unknown): HoldRequest {
  const request = parseAvailabilityRequest(input);
  const time = toRecord(input).get("time");
  if (typeof time !== "string") {
    throw new BookingRequestError("Invalid booking request.");
  }
  return { ...request, time };
}

/** Reads an untrusted object's own fields, each typed `unknown`. */
function toRecord(input: unknown): Map<string, unknown> {
  if (typeof input !== "object" || input === null) {
    throw new BookingRequestError("Invalid booking request.");
  }
  return new Map(Object.entries(input));
}

/** Thrown when confirming a hold that has expired, been released or never existed. */
export class HoldExpiredError extends Error {
  override name = "HoldExpiredError";
}

export const HOLD_EXPIRED_MESSAGE =
  "Your hold on this table has run out. Please choose a time again.";

/** Longest values accepted for each guest detail. */
export const GUEST_NAME_MAX = 100;
export const GUEST_EMAIL_MAX = 254;
export const GUEST_NOTES_MAX = 500;

/**
 * Whether `phone` looks like a phone number: 7–15 digits (the
 * international maximum), written with spaces, dashes, dots, brackets or a
 * leading `+`.
 */
export function isPhoneNumber(phone: string): boolean {
  const digits = phone.replace(/\D/g, "").length;
  return /^\+?[\d\s().-]+$/.test(phone) && digits >= 7 && digits <= 15;
}

/**
 * Validates guest details, in the form and again on the server.
 *
 * - Name: required, up to {@link GUEST_NAME_MAX} characters.
 * - Email: required, one `@` and a dot in the domain; nothing stricter,
 *   since only sending a message proves an address works.
 * - Phone: required, 7–15 digits (the international maximum), written with
 *   spaces, dashes, dots, brackets or a leading `+`.
 * - Special requests: optional, up to {@link GUEST_NOTES_MAX} characters.
 *
 * @returns the details with surrounding whitespace trimmed, and a message
 *   for each invalid field (empty when all are valid).
 */
export function validateGuestDetails(input: GuestDetails): {
  details: GuestDetails;
  errors: GuestDetailsErrors;
} {
  const details: GuestDetails = {
    name: input.name.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    notes: input.notes.trim(),
  };
  const errors: GuestDetailsErrors = {};

  if (!details.name) {
    errors.name = "Enter your name.";
  } else if (details.name.length > GUEST_NAME_MAX) {
    errors.name = `Use ${GUEST_NAME_MAX} characters or fewer.`;
  }

  if (!details.email) {
    errors.email = "Enter your email address.";
  } else if (
    details.email.length > GUEST_EMAIL_MAX ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)
  ) {
    errors.email = "Enter an email address like name@example.com.";
  }

  if (!details.phone) {
    errors.phone = "Enter a phone number, in case we need to reach you.";
  } else if (!isPhoneNumber(details.phone)) {
    errors.phone = "Enter a phone number with 7 to 15 digits.";
  }

  if (details.notes.length > GUEST_NOTES_MAX) {
    errors.notes = `Keep special requests to ${GUEST_NOTES_MAX} characters.`;
  }

  return { details, errors };
}

/**
 * Turns untrusted input (e.g. a Server Action argument) into valid guest
 * details. A missing `notes` field counts as none.
 *
 * @throws {BookingRequestError} if a field is missing, has the wrong type
 *   or breaks a rule in {@link validateGuestDetails}.
 */
export function parseGuestDetails(input: unknown): GuestDetails {
  const fields = toRecord(input);
  const [name, email, phone, notes = ""] = [
    "name",
    "email",
    "phone",
    "notes",
  ].map((key) => fields.get(key));
  if (
    typeof name !== "string" ||
    typeof email !== "string" ||
    typeof phone !== "string" ||
    typeof notes !== "string"
  ) {
    throw new BookingRequestError("Invalid guest details.");
  }

  const { details, errors } = validateGuestDetails({
    name,
    email,
    phone,
    notes,
  });
  const firstError = Object.values(errors)[0];
  if (firstError) throw new BookingRequestError(firstError);
  return details;
}

/** Characters used in booking references: no 0/O or 1/I, which are easy to confuse. */
const REFERENCE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const REFERENCE_LENGTH = 6;

/**
 * A random booking reference such as `"7K3Q9P"`, short enough to read out
 * on the phone. 32 characters (a power of two, so every byte maps evenly)
 * over 6 places gives about a billion references; the database rejects a
 * repeat and the caller draws again.
 */
export function generateReference(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(REFERENCE_LENGTH));
  return Array.from(
    bytes,
    (byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length],
  ).join("");
}

/** A reference as guests see it, e.g. `"7K3Q9P"` → `"HW-7K3Q9P"`. */
export function formatReference(reference: string): string {
  return `HW-${reference}`;
}

/** Thrown when no booking matches a reference and email. */
export class BookingNotFoundError extends Error {
  override name = "BookingNotFoundError";
}

/** Thrown when a booking can no longer be changed online: cancelled or started. */
export class BookingClosedError extends Error {
  override name = "BookingClosedError";
}

// One message whichever part is wrong, so a reference can't be confirmed
// by trying emails, or the other way round.
export const BOOKING_NOT_FOUND_MESSAGE =
  "We couldn't find a booking with that reference and email. Check both and try again.";
export const BOOKING_CANCELLED_MESSAGE = "This booking has been cancelled.";
export const BOOKING_STARTED_MESSAGE =
  "This booking has already started, so it can't be changed online. Please contact the restaurant.";

/**
 * Requests on the manage-booking and manage-order pages, together, that
 * one client may make per window.
 * Each request proves ownership with a reference and email, so this is
 * what stops references being guessed.
 */
export const MANAGE_ATTEMPTS_PER_WINDOW = 30;
export const MANAGE_ATTEMPT_WINDOW_MINUTES = 10;

/**
 * Normalises a reference as a guest might type it: `"hw-7k3q9p"`,
 * `" HW 7K3Q9P "` and `"7k3q9p"` all become `"7K3Q9P"`.
 *
 * @param prefix - what people see before it: `HW` for a booking, `PU` for
 *   a pickup order.
 * @returns the reference, or `null` if it can't be one.
 */
export function parseReference(
  value: string,
  prefix: "HW" | "PU" = "HW",
): string | null {
  const compact = value.toUpperCase().replace(/[\s-]/g, "");
  // Only an extra prefix: a reference can itself start with those letters.
  const reference =
    compact.length === REFERENCE_LENGTH + 2 && compact.startsWith(prefix)
      ? compact.slice(2)
      : compact;
  return new RegExp(`^[${REFERENCE_ALPHABET}]{${REFERENCE_LENGTH}}$`).test(
    reference,
  )
    ? reference
    : null;
}

/**
 * Turns untrusted input into a booking lookup.
 *
 * @throws {BookingRequestError} if a field is missing or not text.
 * @throws {BookingNotFoundError} if the reference can't be one, with the
 *   same message as a lookup that finds nothing.
 */
export function parseBookingLookup(input: unknown): BookingLookup {
  const fields = toRecord(input);
  const reference = fields.get("reference");
  const email = fields.get("email");
  if (typeof reference !== "string" || typeof email !== "string") {
    throw new BookingRequestError("Invalid booking lookup.");
  }
  const parsed = parseReference(reference);
  if (!parsed || !email.trim()) {
    throw new BookingNotFoundError(BOOKING_NOT_FOUND_MESSAGE);
  }
  return { reference: parsed, email: email.trim() };
}

/**
 * Turns untrusted input into a search for new times for a booking. Only
 * checks types; the service applies the booking rules.
 *
 * @throws {BookingRequestError} unless `date` is text and `partySize` a number.
 */
export function parseChangeSearch(
  input: unknown,
): Pick<BookingChange, "date" | "partySize"> {
  const fields = toRecord(input);
  const date = fields.get("date");
  const partySize = fields.get("partySize");
  if (typeof date !== "string" || typeof partySize !== "number") {
    throw new BookingRequestError("Invalid booking change.");
  }
  return { date, partySize };
}

/**
 * {@link parseChangeSearch} plus a text `time`.
 *
 * @throws {BookingRequestError} if any field is missing or has the wrong type.
 */
export function parseBookingChange(input: unknown): BookingChange {
  const search = parseChangeSearch(input);
  const time = toRecord(input).get("time");
  if (typeof time !== "string") {
    throw new BookingRequestError("Invalid booking change.");
  }
  return { ...search, time };
}

/** Thrown when a client makes too many manage-booking requests in a window. */
export class TooManyAttemptsError extends Error {
  override name = "TooManyAttemptsError";
}

export const TOO_MANY_MANAGE_ATTEMPTS_MESSAGE =
  "Too many attempts. Please wait a few minutes and try again.";

/** Errors whose message is written for the guest. */
const guestFacingErrors = [
  BookingRequestError,
  SlotUnavailableError,
  HoldLimitError,
  HoldExpiredError,
  BookingNotFoundError,
  BookingClosedError,
  TooManyAttemptsError,
];

/**
 * What to tell the guest about a failed request: booking errors explain
 * themselves; anything else (a lost connection, a server error) gets a
 * generic message, so internal details never reach the page.
 */
export function messageForGuest(error: unknown): string {
  return guestFacingErrors.some((ErrorClass) => error instanceof ErrorClass)
    ? (error as Error).message
    : "Something went wrong. Please try again.";
}

/** When a booking starts, as a sortable `YYYY-MM-DD HH:mm` string. */
function startOf(booking: ManagedBooking): string {
  return `${booking.request.date} ${booking.request.time}`;
}

/**
 * Orders a guest's bookings for their account: upcoming ones (those that
 * can still be changed) soonest first, then past and cancelled ones,
 * latest first. Both booking services return this order.
 */
export function orderAccountBookings(
  bookings: readonly ManagedBooking[],
): ManagedBooking[] {
  const upcoming = bookings
    .filter((booking) => booking.canChange)
    .sort((a, b) => startOf(a).localeCompare(startOf(b)));
  const earlier = bookings
    .filter((booking) => !booking.canChange)
    .sort((a, b) => startOf(b).localeCompare(startOf(a)));
  return [...upcoming, ...earlier];
}
