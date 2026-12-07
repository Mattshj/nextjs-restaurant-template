import { addDays, format, isValid, parse } from "date-fns";

import { locations } from "@/lib/data/locations";
import type { AvailabilityRequest, HoldRequest, LocationId } from "@/lib/types";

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
