import { differenceInCalendarDays, format } from "date-fns";

import {
  DEFAULT_LOCATION_ID,
  parseIsoDate,
  parseLocationId,
} from "@/lib/booking";
import { INSIGHTS_PATH } from "@/lib/auth/rules";
import type { LocationId } from "@/lib/types";

import { shiftDate } from "./day";

/** Days shown when the URL doesn't choose a range: today and the 27 before. */
export const DEFAULT_RANGE_DAYS = 28;
/** The longest range, in days, so one page never reads years of bookings. */
export const MAX_RANGE_DAYS = 366;

export const RANGE_INCOMPLETE_MESSAGE = "Choose both a start and an end date.";
export const RANGE_BACKWARDS_MESSAGE =
  "The start date must be on or before the end date.";
export const RANGE_TOO_LONG_MESSAGE = `Choose a range of at most ${MAX_RANGE_DAYS} days.`;

/** The insights page's URL parameters, as Next.js passes them. */
export type InsightsParams = {
  location?: string | string[];
  from?: string | string[];
  to?: string | string[];
};

/** A location and an inclusive range of service days, `YYYY-MM-DD`. */
export type InsightsRange = {
  locationId: LocationId;
  from: string;
  to: string;
};

/** Reads `?location=`; an unknown one falls back to the default location. */
export function parseInsightsLocation(params: InsightsParams): LocationId {
  return parseLocationId(first(params.location)) ?? DEFAULT_LOCATION_ID;
}

/**
 * Reads `?from=` and `?to=` against today at the location. Without either,
 * the last {@link DEFAULT_RANGE_DAYS} days up to today. A range that is
 * incomplete, invalid, backwards or longer than {@link MAX_RANGE_DAYS}
 * days falls back to that default, with a message saying why.
 */
export function parseInsightsRange(
  params: Pick<InsightsParams, "from" | "to">,
  today: string,
): { from: string; to: string; error: string | null } {
  const fallback = (error: string | null) => ({
    from: shiftDate(today, -(DEFAULT_RANGE_DAYS - 1)),
    to: today,
    error,
  });
  const from = first(params.from)?.trim() ?? "";
  const to = first(params.to)?.trim() ?? "";
  if (!from && !to) return fallback(null);

  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end) return fallback(RANGE_INCOMPLETE_MESSAGE);
  const days = differenceInCalendarDays(end, start) + 1;
  if (days < 1) return fallback(RANGE_BACKWARDS_MESSAGE);
  if (days > MAX_RANGE_DAYS) return fallback(RANGE_TOO_LONG_MESSAGE);
  return { from, to, error: null };
}

/** The range for display, e.g. `"1 Nov – 28 Nov 2026"`. */
export function formatRange(from: string, to: string): string {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end) return `${from} – ${to}`;
  if (from === to) return format(end, "d MMM yyyy");
  const sameYear = start.getFullYear() === end.getFullYear();
  return `${format(start, sameYear ? "d MMM" : "d MMM yyyy")} – ${format(end, "d MMM yyyy")}`;
}

/** Link to the insights page for a location and range. */
export function insightsHref({ locationId, from, to }: InsightsRange): string {
  return `${INSIGHTS_PATH}?${new URLSearchParams({ location: locationId, from, to })}`;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
