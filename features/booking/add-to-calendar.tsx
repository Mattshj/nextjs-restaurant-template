"use client";

import { CalendarPlusIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import {
  bookingCalendarEvent,
  calendarFile,
  calendarFileName,
  type CalendarBooking,
} from "@/lib/calendar";

type AddToCalendarProps = Omit<
  ComponentProps<typeof Button>,
  "type" | "onClick" | "children" | "asChild"
> & {
  booking: CalendarBooking;
  locationName: string;
};

/**
 * Downloads the booking as a calendar file (`.ics`), which every calendar
 * app opens. Built in the browser from what the page already shows, so no
 * endpoint hands out bookings.
 */
export function AddToCalendar({
  booking,
  locationName,
  variant = "outline",
  ...buttonProps
}: AddToCalendarProps) {
  function download() {
    const event = bookingCalendarEvent(
      booking,
      locationName,
      new URL(window.location.origin),
    );
    const file = new Blob([calendarFile(event)], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = calendarFileName(booking.reference);
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <Button {...buttonProps} type="button" variant={variant} onClick={download}>
      <CalendarPlusIcon aria-hidden="true" />
      Add to calendar
    </Button>
  );
}
