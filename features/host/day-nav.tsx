import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { locations } from "@/lib/data/locations";
import { dayHref, shiftDate } from "@/lib/host/day";
import { cn } from "@/lib/utils";
import type { LocationId } from "@/lib/types";

type DayNavProps = {
  locationId: LocationId;
  date: string;
  /** Today at the location, so "Today" can be offered when away from it. */
  today: string;
  /** The page it's on, when not the dashboard, e.g. `/host/orders`. */
  path?: string;
};

const labelClass = "text-sm font-semibold text-muted-on-graphite";

/**
 * Picks the location and day a staff page shows. Plain links and a GET
 * form: the choice lives in the URL, works without JavaScript and can be
 * bookmarked. Sits inside `surface-dark`.
 */
export function DayNav({
  locationId,
  date,
  today,
  path = "/host",
}: DayNavProps) {
  const href = (id: LocationId, day: string) => dayHref(id, day, path);

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <nav aria-label="Locations" className="flex flex-col gap-2">
        <span className={labelClass}>Location</span>
        <ul className="flex flex-wrap gap-2">
          {locations.map((location) => {
            const current = location.id === locationId;
            return (
              <li key={location.id}>
                <Link
                  href={href(location.id, date)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex h-11 items-center rounded-full border px-5 font-semibold transition-colors",
                    current
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-current hover:bg-current/10",
                  )}
                >
                  {location.name}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
        <nav aria-label="Days" className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={href(locationId, shiftDate(date, -1))}>
              <ChevronLeft aria-hidden="true" />
              Previous day
            </Link>
          </Button>
          {date !== today && (
            <Button asChild variant="outline">
              <Link href={href(locationId, today)}>Today</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link href={href(locationId, shiftDate(date, 1))}>
              Next day
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        </nav>

        <form action={path} className="flex items-end gap-2">
          <input type="hidden" name="location" value={locationId} />
          <div className="flex flex-col gap-2">
            <label htmlFor="host-date" className={labelClass}>
              Go to date
            </label>
            <Input
              id="host-date"
              type="date"
              name="date"
              defaultValue={date}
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
