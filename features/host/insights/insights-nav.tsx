import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { INSIGHTS_PATH } from "@/lib/auth/rules";
import { locations } from "@/lib/data/locations";
import { insightsHref, type InsightsRange } from "@/lib/host/range";
import { shiftDate } from "@/lib/host/day";
import { cn } from "@/lib/utils";

type InsightsNavProps = InsightsRange & {
  /** Today at the location, which the presets end on. */
  today: string;
};

/** Ranges offered in one click, ending today. */
const PRESET_DAYS = [7, 28, 90] as const;

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const pillClass =
  "inline-flex h-11 items-center rounded-full border px-5 font-semibold transition-colors";
const currentPill = "border-primary bg-primary text-primary-foreground";
const otherPill = "border-current hover:bg-current/10";

/**
 * Picks the location and the range the insights cover, in one row above
 * everything they scope: presets first, then a custom range. Plain links
 * and a GET form, as on the day sheet: the choice lives in the URL, works
 * without JavaScript and can be bookmarked. Sits inside `surface-dark`.
 */
export function InsightsNav({ locationId, from, to, today }: InsightsNavProps) {
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Locations" className="flex flex-col gap-2">
        <span className={labelClass}>Location</span>
        <ul className="flex flex-wrap gap-2">
          {locations.map((location) => {
            const current = location.id === locationId;
            return (
              <li key={location.id}>
                <Link
                  href={insightsHref({ locationId: location.id, from, to })}
                  aria-current={current ? "page" : undefined}
                  className={cn(pillClass, current ? currentPill : otherPill)}
                >
                  {location.name}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <nav aria-label="Ranges" className="flex flex-col gap-2">
          <span className={labelClass}>Range</span>
          <ul className="flex flex-wrap gap-2">
            {PRESET_DAYS.map((days) => {
              const start = shiftDate(today, -(days - 1));
              const current = from === start && to === today;
              return (
                <li key={days}>
                  <Link
                    href={insightsHref({ locationId, from: start, to: today })}
                    aria-current={current ? "page" : undefined}
                    className={cn(pillClass, current ? currentPill : otherPill)}
                  >
                    Last {days} days
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <form action={INSIGHTS_PATH} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="location" value={locationId} />
          <div className="flex flex-col gap-2">
            <label htmlFor="insights-from" className={labelClass}>
              From
            </label>
            <Input
              id="insights-from"
              type="date"
              name="from"
              defaultValue={from}
              required
              className="h-11 w-auto"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="insights-to" className={labelClass}>
              To
            </label>
            <Input
              id="insights-to"
              type="date"
              name="to"
              defaultValue={to}
              required
              className="h-11 w-auto"
            />
          </div>
          <Button type="submit" variant="outline">
            Show
          </Button>
        </form>
      </div>
    </div>
  );
}
