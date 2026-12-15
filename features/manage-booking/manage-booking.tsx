"use client";

import { format } from "date-fns";
import { useEffect, useRef, useState } from "react";

import { LookupForm } from "@/components/lookup-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AddToCalendar } from "@/features/booking/add-to-calendar";
import {
  BOOKING_CANCELLED_MESSAGE,
  BOOKING_STARTED_MESSAGE,
  formatPartySize,
  formatReference,
  formatTime,
  messageForGuest,
  parseIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type {
  BookingChangeService,
  BookingLookup,
  ManageBookingService,
  ManagedBooking,
} from "@/lib/types";

import { actionManageService } from "./action-service";
import { ChangeBookingForm } from "./change-booking-form";

type ManageBookingProps = {
  /** Prefills the lookup form's reference, e.g. from `?reference=`. */
  initialReference?: string;
  /** Booking source: Server Actions by default; tests inject their own. */
  service?: ManageBookingService;
};

type Found = { lookup: BookingLookup; booking: ManagedBooking };
type Mode = "view" | "change" | "cancel";

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

export const BOOKING_CHANGED_NOTICE = "Your booking has been changed.";
export const BOOKING_CANCELLED_NOTICE =
  "Your booking has been cancelled and the table released.";

/**
 * The manage-booking flow: find a booking by reference and email, then
 * change its date, time or party size, or cancel it. Each step replaces the
 * last, so focus moves to the booking's heading whenever it is shown again.
 */
export function ManageBooking({
  initialReference,
  service = actionManageService,
}: ManageBookingProps) {
  const [found, setFound] = useState<Found | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped to move focus to the booking heading once it has rendered.
  const [focusRequest, setFocusRequest] = useState(0);

  function show(next: Found, message: string | null = null) {
    setFound(next);
    setMode("view");
    setNotice(message);
    setFocusRequest((count) => count + 1);
  }

  if (!found) {
    return (
      <LookupForm
        noun="booking"
        prefix="HW"
        initialReference={initialReference}
        onFind={async (lookup) => {
          try {
            show({ lookup, booking: await service.findBooking(lookup) });
            return null;
          } catch (error) {
            return messageForGuest(error);
          }
        }}
      />
    );
  }

  const { lookup, booking } = found;
  const locationName =
    locations.find((item) => item.id === booking.request.locationId)?.name ??
    booking.request.locationId;

  return (
    <div className="flex flex-col gap-6">
      <BookingSummary
        booking={booking}
        locationName={locationName}
        notice={notice}
        focusRequest={focusRequest}
      />

      {mode === "view" && (
        <div className="flex flex-col gap-3 sm:flex-row">
          {booking.canChange && (
            <>
              <Button
                type="button"
                size="lg"
                className="font-bold"
                onClick={() => {
                  setNotice(null);
                  setMode("change");
                }}
              >
                Change booking
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => {
                  setNotice(null);
                  setMode("cancel");
                }}
              >
                Cancel booking
              </Button>
              <AddToCalendar
                booking={booking}
                locationName={locationName}
                size="lg"
              />
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="lg"
            onClick={() => {
              setFound(null);
              setNotice(null);
            }}
          >
            Find another booking
          </Button>
        </div>
      )}

      {mode === "change" && (
        <ChangeBookingForm
          lookup={lookup}
          booking={booking}
          locationName={locationName}
          service={service}
          onChanged={(changed) =>
            show({ lookup, booking: changed }, BOOKING_CHANGED_NOTICE)
          }
          onKeep={() => show(found)}
        />
      )}

      {mode === "cancel" && (
        <CancelConfirmation
          lookup={lookup}
          service={service}
          onCancelled={(cancelled) =>
            show({ lookup, booking: cancelled }, BOOKING_CANCELLED_NOTICE)
          }
          onKeep={() => show(found)}
        />
      )}
    </div>
  );
}

function BookingSummary({
  booking,
  locationName,
  notice,
  focusRequest,
}: {
  booking: ManagedBooking;
  locationName: string;
  notice: string | null;
  focusRequest: number;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusRequest > 0) headingRef.current?.focus();
  }, [focusRequest]);

  const cancelled = booking.status === "cancelled";
  const day = parseIsoDate(booking.request.date);
  const details = [
    ["Location", locationName],
    ["Date", day ? format(day, "EEEE d MMMM yyyy") : booking.request.date],
    ["Time", formatTime(booking.request.time)],
    ["Guests", formatPartySize(booking.request.partySize)],
  ] as const;

  return (
    <section aria-labelledby="managed-booking" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id="managed-booking"
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-2xl font-extrabold tracking-heading"
          >
            Booking{" "}
            <span className="whitespace-nowrap text-tangerine">
              {formatReference(booking.reference)}
            </span>
          </h2>
          <Badge variant={cancelled ? "default" : "primary"} size="sm">
            {cancelled ? "Cancelled" : "Confirmed"}
          </Badge>
        </div>
        <p className={labelClass}>Booked by {booking.guestName}</p>
        {/* Always rendered, so screen readers announce a new notice. */}
        <p role="status" className="font-semibold">
          {notice}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {details.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1">
            <dt className={labelClass}>{term}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      {!booking.canChange && (
        <p className={labelClass}>
          {cancelled ? BOOKING_CANCELLED_MESSAGE : BOOKING_STARTED_MESSAGE}
        </p>
      )}
    </section>
  );
}

/**
 * Asks before cancelling, since a cancelled booking can't be restored and
 * its table may be taken straight away. Focus moves to the question so it
 * is read out first. Also used on a guest's account page.
 */
export function CancelConfirmation({
  lookup,
  service,
  onCancelled,
  onKeep,
}: {
  lookup: BookingLookup;
  service: BookingChangeService;
  onCancelled: (booking: ManagedBooking) => void;
  onKeep: () => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    questionRef.current?.focus();
  }, []);

  async function cancel() {
    if (cancelling) return;
    setCancelling(true);
    setFailure(null);
    try {
      onCancelled(await service.cancelBooking(lookup));
    } catch (error) {
      setFailure(messageForGuest(error));
    } finally {
      setCancelling(false);
    }
  }

  return (
    <section
      aria-labelledby="cancel-booking"
      className="flex flex-col gap-4 border-t border-graphite-border pt-6"
    >
      <div className="flex flex-col gap-1.5">
        <h3
          id="cancel-booking"
          ref={questionRef}
          tabIndex={-1}
          className="font-heading text-xl font-bold tracking-heading"
        >
          Cancel this booking?
        </h3>
        <p className={labelClass}>
          Your table will be released for other guests. This can&rsquo;t be
          undone.
        </p>
      </div>
      {failure && (
        <p role="alert" className={errorClass}>
          {failure}
        </p>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          size="lg"
          disabled={cancelling}
          onClick={cancel}
          className="font-bold"
        >
          {cancelling ? "Cancelling…" : "Yes, cancel booking"}
        </Button>
        <Button type="button" variant="outline" size="lg" onClick={onKeep}>
          Keep booking
        </Button>
      </div>
    </section>
  );
}
