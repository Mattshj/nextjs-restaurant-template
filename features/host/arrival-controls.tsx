"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import type { DayBooking } from "@/lib/types";

import { markArrivalAction, type ArrivalState } from "./actions";

type ArrivalControlsProps = {
  booking: Pick<DayBooking, "id" | "guestName" | "arrival" | "source">;
  /** Whether the booking's time has passed, so it can be a no-show. */
  due: boolean;
  /** Handles the click: the Server Action by default; tests inject one. */
  action?: (
    previous: ArrivalState,
    formData: FormData,
  ) => Promise<ArrivalState>;
};

const initialState: ArrivalState = { message: null };

/**
 * Buttons to mark one of today's bookings: "Seat", "No-show" once its time
 * has passed, and "Undo" once marked ("Remove" for a walk-in, which undoes
 * it altogether). A plain form, so it works before hydration. Each button
 * names the guest for screen readers, since every row has the same ones.
 */
export function ArrivalControls({
  booking,
  due,
  action = markArrivalAction,
}: ArrivalControlsProps) {
  const undo = booking.source === "walk_in" ? "Remove" : "Undo";
  const [state, formAction, pending] = useActionState(action, initialState);
  // "Seat Sam Lee": starts with the visible word, so voice control works.
  const label = (verb: string) => `${verb} ${booking.guestName}`;

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="bookingId" value={booking.id} />
      <div className="flex flex-wrap gap-2">
        {booking.arrival === null ? (
          <>
            <Button
              type="submit"
              name="arrival"
              value="seated"
              size="sm"
              disabled={pending}
              aria-label={label("Seat")}
            >
              Seat
            </Button>
            {due && (
              <Button
                type="submit"
                name="arrival"
                value="no_show"
                size="sm"
                variant="outline"
                disabled={pending}
                aria-label={label("No-show")}
              >
                No-show
              </Button>
            )}
          </>
        ) : (
          <Button
            type="submit"
            name="arrival"
            value="undo"
            size="sm"
            variant="outline"
            disabled={pending}
            aria-label={label(undo)}
          >
            {undo}
          </Button>
        )}
      </div>
      <p aria-live="polite" className="text-sm font-semibold empty:hidden">
        {state.message}
      </p>
    </form>
  );
}
