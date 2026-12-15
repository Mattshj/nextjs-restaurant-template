import { addDays } from "date-fns";

import {
  DEFAULT_LOCATION_ID,
  parseIsoDate,
  parseLocationId,
  toIsoDate,
} from "@/lib/booking";
import type { LocationId } from "@/lib/types";

/** The host dashboard's URL parameters, as Next.js passes them. */
export type DayParams = {
  location?: string | string[];
  date?: string | string[];
};

/**
 * Reads `?location=` and `?date=`. An unknown location falls back to the
 * default one; a missing or invalid date is `null`, meaning today at that
 * location (which only the database knows, from its timezone).
 */
export function parseDayParams(params: DayParams): {
  locationId: LocationId;
  date: string | null;
} {
  const location = first(params.location);
  const date = first(params.date);
  return {
    locationId: parseLocationId(location) ?? DEFAULT_LOCATION_ID,
    date: date && parseIsoDate(date) ? date : null,
  };
}

/**
 * Link to a staff page for a location and date: the dashboard, unless
 * `path` says otherwise.
 */
export function dayHref(
  locationId: LocationId,
  date: string,
  path = "/host",
): string {
  return `${path}?${new URLSearchParams({ location: locationId, date })}`;
}

/** The date `days` days after `date` (before, if negative), as `YYYY-MM-DD`. */
export function shiftDate(date: string, days: number): string {
  const day = parseIsoDate(date);
  if (!day) throw new RangeError(`Invalid date "${date}".`);
  return toIsoDate(addDays(day, days));
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
