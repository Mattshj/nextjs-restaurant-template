"use client";

import { format } from "date-fns";
import { useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GuestFields, useGuestDetails } from "@/features/booking/guest-fields";
import { formatTime, parseIsoDate } from "@/lib/booking";
import {
  BASKET_EMPTY_MESSAGE,
  pickupDates,
  validateOrderGuest,
} from "@/lib/orders";
import type {
  GuestDetails,
  LocationId,
  PickupOptions,
  PlacedOrder,
  SavedGuestDetails,
} from "@/lib/types";

import type { OrderResult } from "./action-result";
import { CHECKOUT_ID } from "./basket-panel";
import { usePickupOptions, type LoadPickupOptions } from "./use-pickup-options";

/** When and for whom, as the form sends it with the basket. */
export type CheckoutDetails = {
  date: string;
  time: string;
  guest: GuestDetails;
};

type CheckoutFormProps = {
  locationId: LocationId;
  locationName: string;
  basketEmpty: boolean;
  /** Places the order; the caller shows the confirmation. */
  onSubmit: (details: CheckoutDetails) => Promise<OrderResult<PlacedOrder>>;
  loadPickupOptions: LoadPickupOptions;
  loadSavedDetails?: () => Promise<SavedGuestDetails | null>;
};

export const TIME_MISSING_MESSAGE = "Choose a pickup time.";

// The order may have gone through before the connection dropped, so "try
// again" alone could get a guest two dinners.
export const ORDER_UNCERTAIN_MESSAGE =
  "Something went wrong. Before you try again, check your email: if there’s a confirmation, your order went through.";

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

/**
 * Last step of an order: when to collect it and who for. The days and times
 * are those the location has left; if the chosen one fills up meanwhile,
 * the server refuses the order and the times are loaded again.
 */
export function CheckoutForm({
  locationId,
  locationName,
  basketEmpty,
  onSubmit,
  loadPickupOptions,
  loadSavedDetails,
}: CheckoutFormProps) {
  const { options, reload } = usePickupOptions(locationId, loadPickupOptions);
  const guest = useGuestDetails({
    validate: validateOrderGuest,
    loadSavedDetails,
  });
  const [chosenDate, setChosenDate] = useState("");
  const [chosenTime, setChosenTime] = useState("");
  const [timeMissing, setTimeMissing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const timeRef = useRef<HTMLButtonElement>(null);
  const ids = { day: useId(), time: useId(), timeError: useId() };

  // A choice only counts while the location still offers it, so one made
  // for another location, or before a time filled up, quietly lapses.
  const days = options?.days ?? [];
  const day = days.find(({ date }) => date === chosenDate) ?? days[0];
  const time = day?.times.includes(chosenTime) ? chosenTime : "";
  const showTimeError = timeMissing && Boolean(day) && !time;
  // Adding a dish answers the complaint that there were none.
  const message =
    failure === BASKET_EMPTY_MESSAGE && !basketEmpty ? null : failure;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setFailure(basketEmpty ? BASKET_EMPTY_MESSAGE : null);
    setTimeMissing(!time);
    const details = guest.check({ focus: Boolean(time) });
    if (!time) timeRef.current?.focus();
    if (basketEmpty || !day || !time || !details) return;

    setSubmitting(true);
    try {
      const result = await onSubmit({ date: day.date, time, guest: details });
      if (result.ok) return;
      setFailure(result.message);
      if (result.error === "time-unavailable") {
        setChosenTime("");
        setTimeMissing(false);
        reload();
      }
    } catch {
      setFailure(ORDER_UNCERTAIN_MESSAGE);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      id={CHECKOUT_ID}
      noValidate
      onSubmit={submit}
      aria-labelledby="checkout-title"
      className="flex scroll-mt-6 flex-col gap-6 rounded-banner surface-dark p-6 md:p-8"
    >
      <div className="flex flex-col gap-2">
        <h2
          id="checkout-title"
          className="font-heading text-3xl font-bold tracking-tight"
        >
          Pickup details
        </h2>
        <p className="text-muted-on-graphite">
          Collecting from {locationName}.{" "}
          <a
            href="#order-location"
            className="font-semibold whitespace-nowrap text-cream underline underline-offset-4"
          >
            Change location
          </a>
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.day} className={labelClass}>
              Day
            </label>
            <Select
              value={day?.date ?? ""}
              onValueChange={setChosenDate}
              disabled={!day}
            >
              <SelectTrigger id={ids.day}>
                <SelectValue placeholder="Choose a day" />
              </SelectTrigger>
              <SelectContent>
                {days.map(({ date }) => (
                  <SelectItem key={date} value={date}>
                    {dayLabel(date, options)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.time} className={labelClass}>
              Time
            </label>
            <Select value={time} onValueChange={setChosenTime} disabled={!day}>
              <SelectTrigger
                ref={timeRef}
                id={ids.time}
                aria-invalid={showTimeError || undefined}
                aria-describedby={showTimeError ? ids.timeError : undefined}
                className="aria-invalid:ring-primary"
              >
                <SelectValue placeholder="Choose a time" />
              </SelectTrigger>
              <SelectContent>
                {day?.times.map((option) => (
                  <SelectItem key={option} value={option}>
                    {formatTime(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {showTimeError && (
              <p id={ids.timeError} className={errorClass}>
                {TIME_MISSING_MESSAGE}
              </p>
            )}
          </div>
        </div>
        <p role="status" className={`${labelClass} empty:hidden`}>
          {options === undefined && `Checking pickup times at ${locationName}…`}
          {options === null && "We couldn’t load the pickup times."}
          {options?.days.length === 0 &&
            `No pickup times left at ${locationName}. Try another location.`}
        </p>
        {options === null && (
          <Button
            type="button"
            variant="outline"
            onClick={reload}
            className="self-start"
          >
            Try again
          </Button>
        )}
      </div>

      <GuestFields
        {...guest.fields}
        notesPlaceholder="Allergies, or anything the kitchen should know…"
      />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <Button
          type="submit"
          size="lg"
          disabled={submitting}
          className="w-full font-bold sm:w-auto"
        >
          {submitting ? "Placing your order…" : "Place order"}
        </Button>
        <p className="text-sm text-muted-on-graphite">
          Nothing to pay now: you pay at the restaurant when you collect.
        </p>
      </div>
      {/* Always present, so a message put in it is announced. */}
      <p role="alert" className="font-semibold text-tangerine empty:hidden">
        {message}
      </p>
    </form>
  );
}

/** E.g. "Today, Tue 15 Dec", in the location's own days. */
function dayLabel(date: string, options: PickupOptions | null | undefined) {
  const day = parseIsoDate(date);
  const label = day ? format(day, "EEE d MMM") : date;
  if (!options) return label;
  const [today, tomorrow] = pickupDates(options.today);
  if (date === today) return `Today, ${label}`;
  if (date === tomorrow) return `Tomorrow, ${label}`;
  return label;
}
