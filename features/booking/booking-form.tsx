"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { format } from "date-fns";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  HOLD_MINUTES,
  HoldExpiredError,
  PARTY_SIZE_MAX,
  PARTY_SIZE_MIN,
  formatPartySize,
  formatTime,
  messageForGuest,
  parseIsoDate,
  parseLocationId,
  toIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import { cn } from "@/lib/utils";
import type {
  AvailabilityRequest,
  BookingFlowService,
  ConfirmedBooking,
  GuestDetails,
  LocationId,
  TableHold,
  TimeSlot,
} from "@/lib/types";

import { actionBookingService } from "./action-service";
import { BookingConfirmation } from "./booking-confirmation";
import { DateField } from "./date-field";
import { GuestDetailsForm } from "./guest-details-form";
import { GuestStepper } from "./guest-stepper";
import { useTableHold } from "./use-table-hold";

type SearchState =
  | { status: "idle" }
  | { status: "loading"; request: AvailabilityRequest }
  | { status: "done"; request: AvailabilityRequest; slots: TimeSlot[] }
  | { status: "error"; request: AvailabilityRequest; message: string };

type BookingFormProps = {
  locationId: LocationId;
  /** Called when the guest picks another location. Omit to make it read-only. */
  onLocationChange?: (locationId: LocationId) => void;
  /**
   * The party size, when the caller keeps it (e.g. from `?party=`), with
   * `onPartySizeChange`. Omit both and the form keeps it, starting at 2.
   */
  partySize?: number;
  onPartySizeChange?: (partySize: number) => void;
  /** Booking service: Server Actions by default; tests inject their own. */
  service?: BookingFlowService;
};

const labelClass = "text-sm font-semibold text-muted-on-graphite";

/**
 * The booking flow: table search (location, date and party size), then
 * selectable time slots. Choosing a time holds the table, confirms with a
 * toast and asks for the guest's details; confirming those shows the
 * booking reference in place of the form.
 *
 * Results belong to the request that produced them. When any input changes,
 * they are hidden rather than shown for the wrong search, responses to
 * superseded searches are ignored, and any table held for the old search is
 * released.
 */
export function BookingForm({
  locationId,
  onLocationChange,
  partySize: controlledPartySize,
  onPartySizeChange,
  service = actionBookingService,
}: BookingFormProps) {
  const [date, setDate] = useState<Date>();
  const [dateMissing, setDateMissing] = useState(false);
  const [ownPartySize, setOwnPartySize] = useState(2);
  const partySize = controlledPartySize ?? ownPartySize;
  const setPartySize = onPartySizeChange ?? setOwnPartySize;
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [selectedTime, setSelectedTime] = useState("");
  const latestSearchId = useRef(0);
  const dateButtonRef = useRef<HTMLButtonElement>(null);
  const tableHold = useTableHold(service);
  // The hold the details form is for, and the booking once confirmed.
  const [held, setHeld] = useState<TableHold | null>(null);
  const [booking, setBooking] = useState<ConfirmedBooking | null>(null);

  const ids = {
    location: useId(),
    slots: useId(),
  };

  const location =
    locations.find((item) => item.id === locationId) ?? locations[0];
  const request: AvailabilityRequest | null = date
    ? { locationId, date: toIsoDate(date), partySize }
    : null;

  // When location, date or party size changes, the old results and chosen
  // time no longer apply, even if the guest later changes back. Reset during
  // render (React's "adjust state on prop change" pattern) because the
  // location arrives as a prop from the URL.
  const inputsKey = `${locationId}|${request?.date ?? ""}|${partySize}`;
  const [resultsKey, setResultsKey] = useState(inputsKey);
  if (inputsKey !== resultsKey) {
    setResultsKey(inputsKey);
    setSearch({ status: "idle" });
    setSelectedTime("");
    setHeld(null);
  }
  const result =
    search.status !== "idle" &&
    request &&
    isSameRequest(search.request, request)
      ? search
      : null;

  const hasSlots = result?.status === "done" && result.slots.length > 0;
  const { release: releaseHold } = tableHold;

  // Once location, date or party size changes, the held table no longer
  // matches what the guest is looking for.
  const showingResults = result !== null;
  useEffect(() => {
    if (!showingResults) releaseHold();
  }, [showingResults, releaseHold]);

  async function findTables(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request) {
      setDateMissing(true);
      dateButtonRef.current?.focus();
      return;
    }

    const searchId = ++latestSearchId.current;
    tableHold.release();
    setHeld(null);
    setSelectedTime("");
    setSearch({ status: "loading", request });
    try {
      const slots = await service.getAvailability(request);
      if (searchId === latestSearchId.current) {
        setSearch({ status: "done", request, slots });
      }
    } catch (error) {
      if (searchId === latestSearchId.current) {
        setSearch({
          status: "error",
          request,
          message: messageForGuest(error),
        });
      }
    }
  }

  async function holdTime(time: string) {
    // Radix reports "" when the selected chip is pressed again; keep the choice.
    if (!time || result?.status !== "done") return;

    setSelectedTime(time);
    try {
      const hold = await tableHold.hold({ ...result.request, time });
      if (!hold) return; // superseded by a newer choice
      setHeld(hold);
      toast.success(`Table held for ${HOLD_MINUTES} minutes`, {
        description: describeHold(location.name, hold.request),
      });
    } catch (error) {
      // Holding released the previous table, so nothing is held now.
      setHeld(null);
      setSelectedTime("");
      toast.error(messageForGuest(error));
    }
  }

  async function confirm(details: GuestDetails) {
    try {
      setBooking(await tableHold.confirm(details));
      // "Table held for 10 minutes" no longer applies once it's booked.
      toast.dismiss();
    } catch (error) {
      if (error instanceof HoldExpiredError) {
        tableHold.release();
        setHeld(null);
        setSelectedTime("");
      }
      toast.error(messageForGuest(error));
    }
  }

  function startOver() {
    setBooking(null);
    setHeld(null);
    setSelectedTime("");
    setSearch({ status: "idle" });
  }

  if (booking) {
    return (
      <BookingConfirmation
        booking={booking}
        locationName={locationNameFor(booking.request.locationId)}
        onBookAnother={startOver}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <form noValidate onSubmit={findTables} className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.location} className={labelClass}>
              Location
            </label>
            <Select
              value={locationId}
              onValueChange={(value) => {
                const id = parseLocationId(value);
                if (id) onLocationChange?.(id);
              }}
            >
              <SelectTrigger id={ids.location}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {locations.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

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

          <Button type="submit" size="lg" className="h-13 w-full font-bold">
            {result?.status === "loading" ? "Finding tables…" : "Find a table"}
          </Button>
        </div>

        <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2.5">
          {/*
          One live region for every search state, so each change is announced
          once. With results, the visible "Open at …" label takes over and the
          count is read to screen readers only.
        */}
          <p
            role="status"
            className={cn(
              labelClass,
              result?.status === "error" && "text-tangerine",
              hasSlots && "sr-only",
            )}
          >
            {statusMessage(result, location.name)}
          </p>
          {hasSlots && (
            <>
              <span id={ids.slots} className={labelClass}>
                Open at {location.name}:
              </span>
              <ToggleGroup
                type="single"
                variant="dark"
                aria-labelledby={ids.slots}
                value={selectedTime}
                onValueChange={holdTime}
              >
                {result.slots.map((slot) => (
                  <ToggleGroupItem key={slot.time} value={slot.time}>
                    {formatTime(slot.time)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </>
          )}
        </div>
      </form>
      {held && (
        <GuestDetailsForm
          hold={held}
          summary={describeHold(location.name, held.request)}
          onConfirm={confirm}
        />
      )}
    </div>
  );
}

function locationNameFor(id: LocationId) {
  return locations.find((item) => item.id === id)?.name ?? id;
}

function isSameRequest(a: AvailabilityRequest, b: AvailabilityRequest) {
  return (
    a.locationId === b.locationId &&
    a.date === b.date &&
    a.partySize === b.partySize
  );
}

function describeHold(
  locationName: string,
  request: AvailabilityRequest & { time: string },
) {
  const day = parseIsoDate(request.date);
  return [
    locationName,
    day ? format(day, "EEE d MMM") : request.date,
    formatTime(request.time),
    formatPartySize(request.partySize),
  ].join(" · ");
}

function statusMessage(
  result: Exclude<SearchState, { status: "idle" }> | null,
  locationName: string,
) {
  if (!result) return "Pick a date and party size, then find a table.";
  switch (result.status) {
    case "loading":
      return `Checking tables at ${locationName}…`;
    case "error":
      return result.message;
    case "done":
      return result.slots.length === 0
        ? `No tables left at ${locationName} on that date. Try another day or a smaller party.`
        : `${result.slots.length} times open at ${locationName}.`;
  }
}
