/**
 * Clean y-axis ticks for counts from 0 to at least `max`: about `count`
 * steps of 1, 2 or 5 times a power of ten, never a fraction. `[0]` when
 * there is nothing to show.
 */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power,
  );
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

/** A count for display, with thousands separated, e.g. `1,284`. */
export function formatCount(value: number): string {
  return value.toLocaleString("en-CA");
}

/** A 0–1 rate as a percentage, e.g. `0.075` → `"7.5%"`, `0.25` → `"25%"`. */
export function formatRate(rate: number): string {
  const percent = rate * 100;
  // One decimal below 10%, where it changes the picture; whole above.
  const shown =
    percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent);
  return `${shown}%`;
}

/**
 * A lead time in minutes, in the unit that reads best: `"45 min"`,
 * `"1 hour"`, `"30 hours"` (under two days), `"1 day"`, `"3.5 days"`.
 */
export function formatLeadTime(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 48 * 60) {
    const hours = Math.round(minutes / 60);
    return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  const days = Math.round((minutes / (24 * 60)) * 10) / 10;
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** An hour of the day, 0–23, as `"5 pm"`, `"12 pm"`, `"12 am"`. */
export function formatHour(hour: number): string {
  const suffix = hour < 12 ? "am" : "pm";
  return `${hour % 12 === 0 ? 12 : hour % 12} ${suffix}`;
}
