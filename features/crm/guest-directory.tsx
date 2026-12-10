import { format } from "date-fns";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatTime, parseIsoDate } from "@/lib/booking";
import {
  guestDirectoryHref,
  guestProfileHref,
  tagBadges,
} from "@/lib/crm/rules";
import { locations } from "@/lib/data/locations";
import type { GuestListing } from "@/lib/types";
import { cn } from "@/lib/utils";

const headerClass = "px-4 py-3 text-sm font-semibold text-muted-foreground";
const cellClass = "px-4 py-3 align-top";

/** A `YYYY-MM-DD` day, e.g. "Fri 4 Dec 2026". */
function formatDay(date: string): string {
  const day = parseIsoDate(date);
  return day ? format(day, "EEE d MMM yyyy") : date;
}

function locationName(id: string): string {
  return locations.find((location) => location.id === id)?.name ?? id;
}

type GuestDirectoryProps = {
  /** The search, empty for every guest. */
  query: string;
  guests: GuestListing[];
  /** Whether this isn't the first page. */
  paged: boolean;
  /** The next page's cursor, `null` on the last page. */
  next: string | null;
};

/**
 * A page of the guest directory: who each guest is (linking to their
 * profile, with their tags, those to act on first, as on the day sheet), how often they've come and not come, when they last came and
 * their next booking. Most recently seated first. Pages go forward with a
 * cursor, and back to the first page; there are no page numbers, because
 * a page starts after a guest, not at a position.
 */
export function GuestDirectory({
  query,
  guests,
  paged,
  next,
}: GuestDirectoryProps) {
  const title = query ? `Guests matching “${query}”` : "All guests";

  return (
    <section
      aria-labelledby="guest-directory-title"
      className="flex flex-col gap-4"
    >
      <h2
        id="guest-directory-title"
        className="font-heading text-2xl font-extrabold tracking-heading"
      >
        {title}
      </h2>

      {guests.length === 0 ? (
        <p className="rounded-card bg-card p-6 text-muted-foreground">
          {paged
            ? "No more guests."
            : query
              ? "No guests match that search. Try part of a name, an email, a phone number or a booking reference."
              : "No guests yet. Guests appear here once they've booked."}
        </p>
      ) : (
        // Scrolls sideways on narrow screens rather than squeezing columns.
        // Focusable and labelled, so keyboard users can scroll it too.
        <div
          role="region"
          aria-labelledby="guest-directory-title"
          tabIndex={0}
          className="overflow-x-auto rounded-card bg-card"
        >
          <table className="w-full min-w-176 border-collapse text-left">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={headerClass}>
                  Guest
                </th>
                <th scope="col" className={cn(headerClass, "text-right")}>
                  Visits
                </th>
                <th scope="col" className={cn(headerClass, "text-right")}>
                  No-shows
                </th>
                <th scope="col" className={headerClass}>
                  Last visit
                </th>
                <th scope="col" className={headerClass}>
                  Next booking
                </th>
              </tr>
            </thead>
            <tbody>
              {guests.map((guest) => (
                <tr
                  key={guest.id}
                  className="border-b border-border last:border-0"
                >
                  <th scope="row" className={cn(cellClass, "font-normal")}>
                    <Link
                      href={guestProfileHref(guest.id)}
                      className="font-semibold underline underline-offset-2"
                    >
                      {guest.name || guest.email}
                    </Link>
                    <span className="block text-sm break-all text-muted-foreground">
                      {guest.email}
                    </span>
                    {guest.tags.length > 0 && (
                      <ul
                        aria-label="Tags"
                        className="mt-2 flex flex-wrap gap-1.5"
                      >
                        {tagBadges(guest.tags).map((badge) => (
                          <li key={badge.label}>
                            <Badge
                              variant={
                                badge.tone === "alert" ? "primary" : "subtle"
                              }
                              size="sm"
                            >
                              {badge.label}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </th>
                  <td className={cn(cellClass, "text-right tabular-nums")}>
                    {guest.visits}
                  </td>
                  <td className={cn(cellClass, "text-right tabular-nums")}>
                    {guest.noShows}
                  </td>
                  <td className={cn(cellClass, "whitespace-nowrap")}>
                    {guest.lastVisit ? (
                      formatDay(guest.lastVisit)
                    ) : (
                      <span className="text-muted-foreground">Not yet</span>
                    )}
                  </td>
                  <td className={cellClass}>
                    {guest.nextBooking ? (
                      <>
                        <span className="whitespace-nowrap">
                          {formatDay(guest.nextBooking.date)},{" "}
                          {formatTime(guest.nextBooking.time)}
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          {locationName(guest.nextBooking.locationId)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(paged || next) && (
        <nav aria-label="Pages" className="flex flex-wrap gap-3">
          {paged && (
            <Button asChild variant="outline">
              <Link href={guestDirectoryHref({ query })}>First page</Link>
            </Button>
          )}
          {next && (
            <Button asChild variant="outline">
              <Link href={guestDirectoryHref({ query, cursor: next })}>
                Next page
              </Link>
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}
