"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  formatPartySize,
  formatReference,
  formatTime,
  parseIsoDate,
} from "@/lib/booking";
import type { ConfirmedBooking } from "@/lib/types";

import { AddToCalendar } from "./add-to-calendar";

type BookingConfirmationProps = {
  booking: ConfirmedBooking;
  locationName: string;
  onBookAnother: () => void;
};

/**
 * Last step of booking: the reference and what was booked. It replaces the
 * form, so focus moves to its heading; keyboard and screen reader users
 * would otherwise be left on an element that no longer exists.
 */
export function BookingConfirmation({
  booking,
  locationName,
  onBookAnother,
}: BookingConfirmationProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const day = parseIsoDate(booking.request.date);
  const details = [
    ["Location", locationName],
    ["Date", day ? format(day, "EEEE d MMMM yyyy") : booking.request.date],
    ["Time", formatTime(booking.request.time)],
    ["Guests", formatPartySize(booking.request.partySize)],
  ] as const;

  return (
    <section
      aria-labelledby="booking-confirmed"
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-2">
        <h3
          id="booking-confirmed"
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-2xl font-extrabold tracking-heading"
        >
          You&rsquo;re booked, {booking.guestName}
        </h3>
        <p className="text-muted-on-graphite">
          Your booking reference is{" "}
          <strong className="font-heading text-xl font-extrabold tracking-wide whitespace-nowrap text-tangerine">
            {formatReference(booking.reference)}
          </strong>
          . Please keep it: with your email, it lets you change or cancel
          online.
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {details.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1">
            <dt className="text-sm font-semibold text-muted-on-graphite">
              {term}
            </dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild variant="outline">
          <Link href={`/manage-booking?reference=${booking.reference}`}>
            Manage this booking
          </Link>
        </Button>
        <AddToCalendar booking={booking} locationName={locationName} />
        <Button type="button" variant="ghost" onClick={onBookAnother}>
          Book another table
        </Button>
      </div>
    </section>
  );
}
