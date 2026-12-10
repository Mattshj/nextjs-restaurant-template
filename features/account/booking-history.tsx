"use client";

import { format } from "date-fns";
import { useState, type SyntheticEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  formatPartySize,
  formatTime,
  messageForGuest,
  parseIsoDate,
} from "@/lib/booking";
import type {
  AccountBookingService,
  BookingSlot,
  BookingTimelineEvent,
} from "@/lib/types";
import { cn } from "@/lib/utils";

/** A slot in a history line, e.g. "Fri 4 Dec, 7:00 pm". */
function describeSlot({ date, time }: BookingSlot): string {
  const day = parseIsoDate(date);
  return `${day ? format(day, "EEE d MMM") : date}, ${formatTime(time)}`;
}

/** " by the restaurant", when staff did it; guests' own events say nothing. */
function byWhom(event: BookingTimelineEvent): string {
  return event.by === "restaurant" ? " by the restaurant" : "";
}

/**
 * One event in plain words, e.g. "Booked", "Moved from Fri 4 Dec,
 * 7:00 pm to Sat 5 Dec, 8:00 pm (party of 4)" or "Seated by the
 * restaurant". Never names a member of staff: events only say
 * "the restaurant".
 */
export function describeBookingEvent(event: BookingTimelineEvent): string {
  switch (event.kind) {
    case "confirmed":
      return `Booked${byWhom(event)}`;
    case "changed": {
      const { from, to } = event;
      const moved = from.date !== to.date || from.time !== to.time;
      const resized = from.partySize !== to.partySize;
      if (!moved) {
        return `Changed from ${formatPartySize(from.partySize)} to ${formatPartySize(to.partySize)}${byWhom(event)}`;
      }
      const party = resized ? ` (party of ${to.partySize})` : "";
      return `Moved from ${describeSlot(from)} to ${describeSlot(to)}${party}${byWhom(event)}`;
    }
    case "cancelled":
      return `Cancelled${byWhom(event)}`;
    case "walk_in":
      return "Seated as a walk-in by the restaurant";
    case "seated":
      return "Seated by the restaurant";
    case "no_show":
      return "Marked as a no-show by the restaurant";
    case "arrival_undone":
      return `The restaurant undid the ${event.undid === "seated" ? "seated" : "no-show"} mark`;
  }
}

type Load =
  | { state: "idle" | "loading" }
  | { state: "loaded"; events: BookingTimelineEvent[] }
  | { state: "error"; message: string };

type BookingHistoryProps = {
  reference: string;
  /** The guest's verified email: the server uses the session's. */
  email: string;
  service: Pick<AccountBookingService, "getBookingTimeline">;
  /** On a dark card, so its text and focus ring follow suit. */
  dark: boolean;
};

/**
 * A "History" disclosure on a booking card: what happened to the booking
 * and when, oldest first. Loads the first time it's opened, or again after
 * a failure. A native `<details>`, so it opens with the keyboard as a
 * button would.
 */
export function BookingHistory({
  reference,
  email,
  service,
  dark,
}: BookingHistoryProps) {
  const [load, setLoad] = useState<Load>({ state: "idle" });

  async function fetchHistory() {
    setLoad({ state: "loading" });
    try {
      const events = await service.getBookingTimeline({ reference, email });
      setLoad({ state: "loaded", events });
    } catch (error) {
      setLoad({ state: "error", message: messageForGuest(error) });
    }
  }

  function onToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (event.currentTarget.open && load.state === "idle") void fetchHistory();
  }

  const muted = dark ? "text-muted-on-graphite" : "text-muted-foreground";
  return (
    <details onToggle={onToggle} className="group">
      <summary
        className={cn(
          "w-fit cursor-pointer rounded-md text-sm font-semibold underline underline-offset-4",
          dark ? "text-cream" : "text-foreground",
        )}
      >
        History
      </summary>
      <div className="mt-3" aria-live="polite">
        {load.state === "loading" && (
          <p className={cn("text-sm", muted)}>Loading history…</p>
        )}
        {load.state === "error" && (
          <div className="flex flex-col items-start gap-2">
            <p
              role="alert"
              // Tangerine text is only legible on the dark cards.
              className={cn(
                "text-sm font-semibold",
                dark ? "text-tangerine" : "text-foreground",
              )}
            >
              {load.message}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void fetchHistory()}
            >
              Try again
            </Button>
          </div>
        )}
        {load.state === "loaded" &&
          (load.events.length === 0 ? (
            <p className={cn("text-sm", muted)}>No history yet.</p>
          ) : (
            <ol className="flex flex-col gap-2 text-sm">
              {load.events.map((event, index) => (
                <li
                  key={`${event.at}-${index}`}
                  className="flex flex-wrap gap-x-2"
                >
                  <span className="font-semibold">
                    {describeBookingEvent(event)}
                  </span>
                  <span aria-hidden="true" className={muted}>
                    ·
                  </span>
                  <time dateTime={event.at} className={muted}>
                    {format(new Date(event.at), "d MMM, h:mm aaa")}
                  </time>
                </li>
              ))}
            </ol>
          ))}
      </div>
    </details>
  );
}
