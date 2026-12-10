"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AddToCalendar } from "@/features/booking/add-to-calendar";
import { ChangeBookingForm } from "@/features/manage-booking/change-booking-form";
import { CancelConfirmation } from "@/features/manage-booking/manage-booking";
import {
  formatPartySize,
  formatReference,
  formatTime,
  parseIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import { bookAgainHref } from "@/lib/data/site";
import type {
  AccountBookingService,
  LocationId,
  ManagedBooking,
} from "@/lib/types";
import { cn } from "@/lib/utils";

import { BookingHistory } from "./booking-history";

/** A location's display name, e.g. `"Old Town"`. */
export function locationName(id: LocationId): string {
  return locations.find((item) => item.id === id)?.name ?? id;
}

/** A booking's day for display, e.g. `"Friday 4 December 2026"`. */
export function bookingDay(date: string): string {
  const day = parseIsoDate(date);
  return day ? format(day, "EEEE d MMMM yyyy") : date;
}

const labelClass = "text-sm font-semibold";

/**
 * One of a guest's bookings on their account. Upcoming ones are dark and
 * can be changed, cancelled or added to a calendar; past and cancelled
 * ones are muted and can be booked again. Every one has its history.
 */
export function BookingCard({
  booking,
  email,
  mode,
  notice,
  focusRequest,
  service,
  onOpen,
  onClose,
  onChanged,
  onCancelled,
}: {
  booking: ManagedBooking;
  email: string;
  mode: "view" | "change" | "cancel";
  notice: string | null;
  focusRequest: number;
  service: AccountBookingService;
  onOpen: (mode: "change" | "cancel") => void;
  onClose: () => void;
  onChanged: (booking: ManagedBooking) => void;
  onCancelled: (booking: ManagedBooking) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusRequest > 0) headingRef.current?.focus();
  }, [focusRequest]);

  const upcoming = booking.canChange;
  const reference = formatReference(booking.reference);
  const where = locationName(booking.request.locationId);
  const date = bookingDay(booking.request.date);
  const status =
    booking.status === "cancelled"
      ? "Cancelled"
      : upcoming
        ? "Confirmed"
        : "Past";
  const details = [
    ["Time", formatTime(booking.request.time)],
    ["Guests", formatPartySize(booking.request.partySize)],
    ["Reference", reference],
  ] as const;
  // The forms take the manage page's lookup; the server ignores the email
  // and uses the session's.
  const lookup = { reference: booking.reference, email };

  return (
    <article
      aria-labelledby={`booking-${booking.reference}`}
      className={cn(
        "flex flex-col gap-5 rounded-card p-6 md:p-8",
        upcoming ? "surface-dark" : "bg-card text-muted-foreground",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id={`booking-${booking.reference}`}
          ref={headingRef}
          tabIndex={-1}
          className={cn(
            "font-heading text-xl font-bold tracking-heading",
            !upcoming && "text-foreground",
          )}
        >
          {where} · {date}
        </h3>
        <Badge variant={upcoming ? "primary" : "subtle"} size="sm">
          {status}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {details.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1">
            <dt
              className={cn(labelClass, upcoming && "text-muted-on-graphite")}
            >
              {term}
            </dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      {/* Always rendered, so screen readers announce a new notice. */}
      <p role="status" className={cn("font-semibold", !notice && "sr-only")}>
        {notice}
      </p>

      {upcoming && mode === "view" && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            type="button"
            size="lg"
            className="font-bold"
            aria-label={`Change booking ${reference}`}
            onClick={() => onOpen("change")}
          >
            Change
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            aria-label={`Cancel booking ${reference}`}
            onClick={() => onOpen("cancel")}
          >
            Cancel
          </Button>
          <AddToCalendar
            booking={booking}
            locationName={where}
            variant="ghost"
            size="lg"
            aria-label={`Add booking ${reference} to your calendar`}
          />
        </div>
      )}

      {!upcoming && (
        <div>
          <Button asChild variant="outline" size="lg">
            <Link
              href={bookAgainHref(booking.request)}
              aria-label={`Book again at ${where}`}
            >
              Book again
            </Link>
          </Button>
        </div>
      )}

      {/* Remounted when the booking changes, so it loads afresh. */}
      <BookingHistory
        key={`${booking.status} ${booking.request.date} ${booking.request.time} ${booking.request.partySize}`}
        reference={booking.reference}
        email={email}
        service={service}
        dark={upcoming}
      />

      {mode === "change" && (
        <ChangeBookingForm
          lookup={lookup}
          booking={booking}
          locationName={where}
          service={service}
          onChanged={onChanged}
          onKeep={onClose}
        />
      )}

      {mode === "cancel" && (
        <CancelConfirmation
          lookup={lookup}
          service={service}
          onCancelled={onCancelled}
          onKeep={onClose}
        />
      )}
    </article>
  );
}
