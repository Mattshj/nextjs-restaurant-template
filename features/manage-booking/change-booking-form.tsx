"use client";

import { useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DateField } from "@/features/booking/date-field";
import { GuestStepper } from "@/features/booking/guest-stepper";
import {
  PARTY_SIZE_MAX,
  PARTY_SIZE_MIN,
  SlotUnavailableError,
  formatTime,
  messageForGuest,
  parseIsoDate,
  toIsoDate,
} from "@/lib/booking";
import { cn } from "@/lib/utils";
import type {
  BookingChangeService,
  BookingLookup,
  ManagedBooking,
  TimeSlot,
} from "@/lib/types";

type ChangeBookingFormProps = {
  lookup: BookingLookup;
  booking: ManagedBooking;
  locationName: string;
  service: BookingChangeService;
  onChanged: (booking: ManagedBooking) => void;
  onKeep: () => void;
};

type Search = { date: string; partySize: number };

type SearchState =
  | { status: "idle" }
  | { status: "loading"; search: Search }
  | { status: "done"; search: Search; slots: TimeSlot[] }
  | { status: "error"; search: Search; message: string };

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

export const CHOOSE_TIME_MESSAGE = "Choose a new time first.";

/**
 * Moves a booking to another date, time or party size at the same
 * location. Nothing is held while the guest chooses: the booking keeps its
 * table until the change is saved, and the save itself checks the new time
 * is still free.
 */
export function ChangeBookingForm({
  lookup,
  booking,
  locationName,
  service,
  onChanged,
  onKeep,
}: ChangeBookingFormProps) {
  const [date, setDate] = useState<Date | undefined>(
    () => parseIsoDate(booking.request.date) ?? undefined,
  );
  const [dateMissing, setDateMissing] = useState(false);
  const [partySize, setPartySize] = useState(booking.request.partySize);
  const [state, setState] = useState<SearchState>({ status: "idle" });
  const [selectedTime, setSelectedTime] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const latestSearchId = useRef(0);
  const dateButtonRef = useRef<HTMLButtonElement>(null);
  const baseId = useId();
  const ids = {
    title: `${baseId}-title`,
    slots: `${baseId}-slots`,
    error: `${baseId}-error`,
  };

  const search: Search | null = date
    ? { date: toIsoDate(date), partySize }
    : null;

  // Results belong to the search that produced them: when the date or party
  // size changes, hide them and forget the chosen time.
  const inputsKey = `${search?.date ?? ""}|${partySize}`;
  const [resultsKey, setResultsKey] = useState(inputsKey);
  if (inputsKey !== resultsKey) {
    setResultsKey(inputsKey);
    setState({ status: "idle" });
    setSelectedTime("");
    setSaveError(null);
  }
  const hasSlots = state.status === "done" && state.slots.length > 0;

  async function findTimes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!search) {
      setDateMissing(true);
      dateButtonRef.current?.focus();
      return;
    }

    const searchId = ++latestSearchId.current;
    setSelectedTime("");
    setSaveError(null);
    setState({ status: "loading", search });
    try {
      const slots = await service.getTimesForChange(lookup, search);
      if (searchId === latestSearchId.current) {
        setState({ status: "done", search, slots });
      }
    } catch (error) {
      if (searchId === latestSearchId.current) {
        setState({ status: "error", search, message: messageForGuest(error) });
      }
    }
  }

  async function save() {
    if (saving || state.status !== "done") return;
    if (!selectedTime) {
      setSaveError(CHOOSE_TIME_MESSAGE);
      document
        .querySelector<HTMLElement>(`[aria-labelledby="${ids.slots}"] button`)
        ?.focus();
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      onChanged(
        await service.changeBooking(lookup, {
          ...state.search,
          time: selectedTime,
        }),
      );
    } catch (error) {
      // Someone else took the time while the guest was choosing.
      if (error instanceof SlotUnavailableError) setSelectedTime("");
      setSaveError(messageForGuest(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby={ids.title}
      className="flex flex-col gap-5 border-t border-graphite-border pt-6"
    >
      <div className="flex flex-col gap-1.5">
        <h3
          id={ids.title}
          className="font-heading text-xl font-bold tracking-heading"
        >
          Change your booking
        </h3>
        <p className={labelClass}>
          Pick a new date, party size and time at {locationName}. Your current
          table stays yours until you save.
        </p>
      </div>

      <form noValidate onSubmit={findTimes} className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
          <DateField
            ref={dateButtonRef}
            date={date}
            missing={dateMissing}
            onChange={(day) => {
              setDate(day);
              setDateMissing(false);
            }}
          />
          <GuestStepper
            value={partySize}
            onChange={setPartySize}
            min={PARTY_SIZE_MIN}
            max={PARTY_SIZE_MAX}
          />
          <Button
            type="submit"
            variant="outline"
            size="lg"
            className="h-13 w-full font-bold"
          >
            {state.status === "loading" ? "Finding times…" : "Find times"}
          </Button>
        </div>

        <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2.5">
          <p
            role="status"
            className={cn(
              labelClass,
              state.status === "error" && "text-tangerine",
              hasSlots && "sr-only",
            )}
          >
            {statusMessage(state)}
          </p>
          {hasSlots && (
            <>
              <span id={ids.slots} className={labelClass}>
                Open at {locationName}:
              </span>
              <ToggleGroup
                type="single"
                variant="dark"
                aria-labelledby={ids.slots}
                aria-describedby={saveError ? ids.error : undefined}
                value={selectedTime}
                onValueChange={(time) => {
                  // Radix reports "" when the chosen chip is pressed again; keep it.
                  if (!time) return;
                  setSelectedTime(time);
                  setSaveError(null);
                }}
              >
                {state.slots.map((slot) => (
                  <ToggleGroupItem key={slot.time} value={slot.time}>
                    {formatTime(slot.time)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </>
          )}
        </div>
      </form>

      {saveError && (
        <p id={ids.error} role="alert" className={errorClass}>
          {saveError}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        {hasSlots && (
          <Button
            type="button"
            size="lg"
            disabled={saving}
            onClick={save}
            className="font-bold"
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        )}
        <Button type="button" variant="ghost" size="lg" onClick={onKeep}>
          Keep current booking
        </Button>
      </div>
    </section>
  );
}

function statusMessage(state: SearchState) {
  switch (state.status) {
    case "idle":
      return "Choose a date and party size, then find times.";
    case "loading":
      return "Checking tables…";
    case "error":
      return state.message;
    case "done":
      return state.slots.length === 0
        ? "No tables left on that date. Try another day or a smaller party."
        : `${state.slots.length} times open.`;
  }
}
