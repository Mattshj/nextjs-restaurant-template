"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AddToCalendar } from "@/features/booking/add-to-calendar";
import { ChangeBookingForm } from "@/features/manage-booking/change-booking-form";
import {
  BOOKING_CANCELLED_NOTICE,
  BOOKING_CHANGED_NOTICE,
  CancelConfirmation,
} from "@/features/manage-booking/manage-booking";
import {
  formatPartySize,
  formatReference,
  formatTime,
  orderAccountBookings,
  parseIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import { bookAgainHref, bookingHref } from "@/lib/data/site";
import type { AccountBookingService, ManagedBooking } from "@/lib/types";
import { cn } from "@/lib/utils";

import { accountBookingService } from "./account-service";
import { BookingHistory } from "./booking-history";

type AccountBookingsProps = {
  /** The guest's bookings, from the server. */
  bookings: ManagedBooking[];
  /** The guest's verified email, which their bookings were made with. */
  email: string;
  /** Change, cancel and history: Server Actions by default; tests inject their own. */
  service?: AccountBookingService;
};

type Open = { reference: string; mode: "change" | "cancel" };
type Notice = { reference: string; message: string; request: number };

/**
 * A signed-in guest's bookings: upcoming ones, which can be changed or
 * cancelled with the manage-booking page's forms, then past and cancelled
 * ones, muted. After a change, the booking moves to its new place and
 * focus follows it.
 */
export function AccountBookings({
  bookings: initial,
  email,
  service = accountBookingService,
}: AccountBookingsProps) {
  const [bookings, setBookings] = useState(initial);
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  if (bookings.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-card bg-card p-6 md:p-8">
        <p className="text-lg">
          No bookings made with{" "}
          <strong className="font-semibold">{email}</strong> yet.
        </p>
        <Button asChild size="lg" className="font-bold">
          <Link href={bookingHref}>Book a table</Link>
        </Button>
      </div>
    );
  }

  function update(updated: ManagedBooking, message: string) {
    setBookings((list) =>
      list.map((booking) =>
        booking.reference === updated.reference ? updated : booking,
      ),
    );
    setOpen(null);
    setNotice((last) => ({
      reference: updated.reference,
      message,
      request: (last?.request ?? 0) + 1,
    }));
  }

  const ordered = orderAccountBookings(bookings);
  const upcoming = ordered.filter((booking) => booking.canChange);
  const earlier = ordered.filter((booking) => !booking.canChange);

  function card(booking: ManagedBooking) {
    const mode =
      open?.reference === booking.reference ? open.mode : ("view" as const);
    const own = notice?.reference === booking.reference ? notice : null;
    return (
      <li key={booking.reference}>
        <BookingCard
          booking={booking}
          email={email}
          mode={mode}
          notice={own?.message ?? null}
          focusRequest={own?.request ?? 0}
          service={service}
          onOpen={(next) => {
            setNotice(null);
            setOpen({ reference: booking.reference, mode: next });
          }}
          onClose={() => setOpen(null)}
          onChanged={(changed) => update(changed, BOOKING_CHANGED_NOTICE)}
          onCancelled={(cancelled) =>
            update(cancelled, BOOKING_CANCELLED_NOTICE)
          }
        />
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <section
        aria-labelledby="upcoming-bookings"
        className="flex flex-col gap-4"
      >
        <h2
          id="upcoming-bookings"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          Upcoming
        </h2>
        {upcoming.length > 0 ? (
          <ul className="flex flex-col gap-4">{upcoming.map(card)}</ul>
        ) : (
          <p className="text-muted-foreground">
            Nothing coming up.{" "}
            <Link
              href={bookingHref}
              className="font-semibold text-foreground underline underline-offset-4"
            >
              Book a table
            </Link>
          </p>
        )}
      </section>

      {earlier.length > 0 && (
        <section
          aria-labelledby="earlier-bookings"
          className="flex flex-col gap-4"
        >
          <h2
            id="earlier-bookings"
            className="font-heading text-2xl font-bold tracking-heading"
          >
            Past and cancelled
          </h2>
          <ul className="flex flex-col gap-3">{earlier.map(card)}</ul>
        </section>
      )}
    </div>
  );
}

const labelClass = "text-sm font-semibold";

function BookingCard({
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
  const locationName =
    locations.find((item) => item.id === booking.request.locationId)?.name ??
    booking.request.locationId;
  const day = parseIsoDate(booking.request.date);
  const date = day ? format(day, "EEEE d MMMM yyyy") : booking.request.date;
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
          {locationName} · {date}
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
            locationName={locationName}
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
              aria-label={`Book again at ${locationName}`}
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
          locationName={locationName}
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
