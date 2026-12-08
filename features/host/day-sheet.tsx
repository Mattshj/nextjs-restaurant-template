import { format } from "date-fns";

import { Badge } from "@/components/ui/badge";
import {
  formatPartySize,
  formatReference,
  formatTime,
  parseIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { DaySheet as DaySheetData } from "@/lib/host";
import { cn } from "@/lib/utils";

const headerClass = "px-4 py-3 text-sm font-semibold text-muted-foreground";
const cellClass = "px-4 py-3 align-top";

/**
 * One location's bookings for one day, in service order: when, who (with
 * a phone link), how many, which table, special requests and status.
 * Cancelled bookings stay listed, muted, so hosts know why a table freed
 * up, but don't count towards the totals.
 */
export function DaySheet({ sheet }: { sheet: DaySheetData }) {
  const { locationId, date, today, bookings } = sheet;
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
                      <span className="block font-semibold">
                        {booking.guestName}
                      </span>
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
                      <Badge
                        variant={cancelled ? "secondary" : "subtle"}
                        size="sm"
                      >
                        {cancelled ? "Cancelled" : "Confirmed"}
                      </Badge>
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

/** E.g. "5 bookings · 14 guests · 1 cancelled". */
function summarise(bookings: DaySheetData["bookings"]) {
  const confirmed = bookings.filter(
    (booking) => booking.status !== "cancelled",
  );
  const guests = confirmed.reduce((sum, booking) => sum + booking.partySize, 0);
  const cancelled = bookings.length - confirmed.length;
  const parts = [
    `${confirmed.length} ${confirmed.length === 1 ? "booking" : "bookings"}`,
    `${guests} ${guests === 1 ? "guest" : "guests"}`,
  ];
  if (cancelled > 0) parts.push(`${cancelled} cancelled`);
  return parts.join(" · ");
}
