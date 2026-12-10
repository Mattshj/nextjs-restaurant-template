import { format } from "date-fns";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  formatPartySize,
  formatReference,
  formatTime,
  parseIsoDate,
} from "@/lib/booking";
import {
  guestBadges,
  guestProfileHref,
  type GuestBadge,
} from "@/lib/crm/rules";
import { locations } from "@/lib/data/locations";
import type { DaySheet as DaySheetData } from "@/lib/host";
import type { DayBooking } from "@/lib/types";
import { cn } from "@/lib/utils";

import { ArrivalControls } from "./arrival-controls";

const headerClass = "px-4 py-3 text-sm font-semibold text-muted-foreground";
const cellClass = "px-4 py-3 align-top";

/**
 * One location's bookings for one day, in service order: when, who (with
 * a link to their profile and a phone link), how many, which table, special requests and status.
 * Cancelled bookings stay listed, muted, so hosts know why a table freed
 * up, but don't count towards the totals.
 *
 * On today's sheet, hosts mark each booking seated or a no-show (once its
 * time has passed), and can undo the mark. Each mark says who made it.
 */
export function DaySheet({ sheet }: { sheet: DaySheetData }) {
  const { locationId, date, today, now, bookings } = sheet;
  const locationName =
    locations.find((location) => location.id === locationId)?.name ??
    locationId;
  const day = parseIsoDate(date);
  const dayLabel = day ? format(day, "EEEE d MMMM yyyy") : date;

  return (
    <section aria-labelledby="day-sheet-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id="day-sheet-title"
            className="font-heading text-2xl font-extrabold tracking-heading"
          >
            {locationName} · {dayLabel}
          </h2>
          {date === today && (
            <Badge variant="primary" size="sm">
              Today
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground">{summarise(bookings)}</p>
      </div>

      {bookings.length === 0 ? (
        <p className="rounded-card bg-card p-6 text-muted-foreground">
          No bookings for this day yet.
        </p>
      ) : (
        // Scrolls sideways on narrow screens rather than squeezing columns.
        // Focusable and labelled, so keyboard users can scroll it too.
        <div
          role="region"
          aria-labelledby="day-sheet-title"
          tabIndex={0}
          className="overflow-x-auto rounded-card bg-card"
        >
          <table className="w-full min-w-176 border-collapse text-left">
            <caption className="sr-only">
              Bookings at {locationName} on {dayLabel}
            </caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={headerClass}>
                  Time
                </th>
                <th scope="col" className={headerClass}>
                  Guest
                </th>
                <th scope="col" className={headerClass}>
                  Party
                </th>
                <th scope="col" className={headerClass}>
                  Table
                </th>
                <th scope="col" className={headerClass}>
                  Requests
                </th>
                <th scope="col" className={headerClass}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((booking) => {
                const cancelled = booking.status === "cancelled";
                return (
                  <tr
                    key={booking.id}
                    className={cn(
                      "border-b border-border last:border-0",
                      cancelled && "text-muted-foreground",
                    )}
                  >
                    <td className={cn(cellClass, "whitespace-nowrap")}>
                      <span className="font-semibold">
                        {formatTime(booking.time)}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        until {formatTime(booking.endTime)}
                      </span>
                    </td>
                    <th scope="row" className={cn(cellClass, "font-normal")}>
                      <span className="flex flex-wrap items-center gap-2 font-semibold">
                        {booking.guestProfileId ? (
                          <Link
                            href={guestProfileHref(booking.guestProfileId)}
                            className="underline underline-offset-2"
                          >
                            {booking.guestName}
                          </Link>
                        ) : (
                          booking.guestName
                        )}
                        {booking.source === "walk_in" && (
                          <Badge variant="subtle" size="sm">
                            Walk-in
                          </Badge>
                        )}
                      </span>
                      {booking.guest && !cancelled && (
                        <GuestBadges badges={guestBadges(booking.guest)} />
                      )}
                      <span className="block text-sm text-muted-foreground">
                        {booking.guestPhone && (
                          <>
                            <a
                              href={`tel:${booking.guestPhone.replace(/[^\d+]/g, "")}`}
                              className="underline underline-offset-2"
                            >
                              {booking.guestPhone}
                            </a>
                            {" · "}
                          </>
                        )}
                        <span className="whitespace-nowrap">
                          {formatReference(booking.reference)}
                        </span>
                      </span>
                    </th>
                    <td className={cn(cellClass, "whitespace-nowrap")}>
                      {formatPartySize(booking.partySize)}
                    </td>
                    <td className={cellClass}>{booking.table}</td>
                    <td className={cn(cellClass, "max-w-64 text-sm")}>
                      {booking.notes || (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </td>
                    <td className={cellClass}>
                      <div className="flex flex-col items-start gap-2">
                        <StatusBadge booking={booking} />
                        {booking.arrival && booking.markedBy && (
                          <span className="text-sm text-muted-foreground">
                            by {booking.markedBy}
                          </span>
                        )}
                        {date === today && !cancelled && (
                          <ArrivalControls
                            booking={booking}
                            due={booking.time <= now}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const badgeVariants = {
  alert: "primary",
  warning: "secondary",
  info: "subtle",
} as const;

/**
 * What the guest's profile says, as text badges (never colour alone):
 * tags to act on first, which visit this is, and past no-shows. They sit
 * in the row header, so they are part of the row's name for screen
 * readers.
 */
function GuestBadges({ badges }: { badges: GuestBadge[] }) {
  return (
    <ul className="mt-1.5 flex flex-wrap gap-1.5">
      {badges.map((badge) => (
        <li key={badge.label}>
          <Badge variant={badgeVariants[badge.tone]} size="sm">
            {badge.label}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function StatusBadge({ booking }: { booking: DayBooking }) {
  if (booking.status === "cancelled") {
    return (
      <Badge variant="secondary" size="sm">
        Cancelled
      </Badge>
    );
  }
  if (booking.arrival === "no_show") {
    return (
      <Badge variant="secondary" size="sm">
        No-show
      </Badge>
    );
  }
  if (booking.arrival === "seated") {
    return (
      <Badge variant="primary" size="sm">
        Seated
      </Badge>
    );
  }
  return (
    <Badge variant="subtle" size="sm">
      Confirmed
    </Badge>
  );
}

/**
 * E.g. "5 bookings · 12 guests · 2 seated · 1 no-show · 1 cancelled".
 * Cancelled bookings aren't counted as bookings; no-shows are, but their
 * guests aren't, since they never came.
 */
function summarise(bookings: DayBooking[]) {
  const kept = bookings.filter((booking) => booking.status !== "cancelled");
  const count = (arrival: DayBooking["arrival"]) =>
    kept.filter((booking) => booking.arrival === arrival).length;
  const guests = kept
    .filter((booking) => booking.arrival !== "no_show")
    .reduce((sum, booking) => sum + booking.partySize, 0);
  const seated = count("seated");
  const noShows = count("no_show");
  const cancelled = bookings.length - kept.length;

  const parts = [
    `${kept.length} ${kept.length === 1 ? "booking" : "bookings"}`,
    `${guests} ${guests === 1 ? "guest" : "guests"}`,
  ];
  if (seated > 0) parts.push(`${seated} seated`);
  if (noShows > 0)
    parts.push(`${noShows} ${noShows === 1 ? "no-show" : "no-shows"}`);
  if (cancelled > 0) parts.push(`${cancelled} cancelled`);
  return parts.join(" · ");
}
