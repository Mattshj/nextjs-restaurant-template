"use client";

import { addDays, format, startOfToday } from "date-fns";
import { CalendarIcon } from "lucide-react";
import { useId, useState, type Ref } from "react";

import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { BOOKING_WINDOW_DAYS } from "@/lib/booking";

type DateFieldProps = {
  date: Date | undefined;
  onChange: (date: Date) => void;
  /** Shows "Choose a date first." and marks the field invalid. */
  missing?: boolean;
  /** The button, so a form can move focus to it. */
  ref?: Ref<HTMLButtonElement>;
};

const labelClass = "text-sm font-semibold text-muted-on-graphite";

/**
 * "Date" field for booking: a button that opens a calendar limited to the
 * booking window. Used by the booking form and the change-booking form.
 */
export function DateField({
  date,
  onChange,
  missing = false,
  ref,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const ids = { label: useId(), value: useId(), error: useId() };

  return (
    <div className="relative flex flex-col gap-2">
      <span id={ids.label} className={labelClass}>
        Date
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {/* Labelled by both spans so screen readers hear the chosen date, not just "Date". */}
          <button
            ref={ref}
            type="button"
            aria-labelledby={`${ids.label} ${ids.value}`}
            data-invalid={missing || undefined}
            aria-describedby={missing ? ids.error : undefined}
            className="flex h-13 w-full items-center justify-between gap-2 rounded-lg bg-background px-3.5 text-left text-base font-medium text-foreground data-invalid:ring-2 data-invalid:ring-primary"
          >
            <span
              id={ids.value}
              className={date ? undefined : "text-muted-foreground"}
            >
              {date ? format(date, "EEE d MMM") : "Choose a date"}
            </span>
            <CalendarIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2">
          <BookingCalendar
            selected={date}
            onSelect={(day) => {
              onChange(day);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {missing && (
        <p
          id={ids.error}
          // Out of the flow on wide screens, so a bottom-aligned row doesn't jump.
          className="text-sm font-semibold text-tangerine lg:absolute lg:top-full lg:mt-1.5"
        >
          Choose a date first.
        </p>
      )}
    </div>
  );
}

/**
 * Calendar limited to today through the booking window. It only renders
 * while the popover is open, so reading the clock here never happens during
 * prerendering.
 */
function BookingCalendar({
  selected,
  onSelect,
}: {
  selected: Date | undefined;
  onSelect: (day: Date) => void;
}) {
  const today = startOfToday();
  const lastDay = addDays(today, BOOKING_WINDOW_DAYS);

  return (
    <Calendar
      mode="single"
      selected={selected}
      onSelect={(day) => day && onSelect(day)}
      defaultMonth={selected ?? today}
      startMonth={today}
      endMonth={lastDay}
      disabled={[{ before: today }, { after: lastDay }]}
      autoFocus
    />
  );
}
