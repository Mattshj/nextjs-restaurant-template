"use client";

import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GUEST_NAME_MAX, PARTY_SIZE_MAX, PARTY_SIZE_MIN } from "@/lib/booking";
import type { LocationId } from "@/lib/types";

import { addWalkInAction, type WalkInState } from "./actions";

type WalkInFormProps = {
  locationId: LocationId;
  /** Handles the attempt: the Server Action by default; tests inject one. */
  action?: (previous: WalkInState, formData: FormData) => Promise<WalkInState>;
};

const labelClass = "text-sm font-semibold";

const initialState: WalkInState = {
  message: null,
  seated: null,
  partySize: "",
  guestName: "",
};

/**
 * Seats a party that walked in at the smallest free table that fits, from
 * now. The name is optional. A plain form posting to a Server Action, so
 * it works before hydration; after a failure it keeps what was typed.
 */
export function WalkInForm({
  locationId,
  action = addWalkInAction,
}: WalkInFormProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const ids = {
    title: useId(),
    partySize: useId(),
    guestName: useId(),
    error: useId(),
  };
  const describedBy = state.message ? ids.error : undefined;

  return (
    <section
      aria-labelledby={ids.title}
      className="flex flex-col gap-4 rounded-card bg-card p-6"
    >
      <h2
        id={ids.title}
        className="font-heading text-xl font-extrabold tracking-heading"
      >
        Seat a walk-in
      </h2>
      <form
        action={formAction}
        className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <input type="hidden" name="location" value={locationId} />
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.partySize} className={labelClass}>
            Party size
          </label>
          <Input
            id={ids.partySize}
            name="partySize"
            type="number"
            inputMode="numeric"
            min={PARTY_SIZE_MIN}
            max={PARTY_SIZE_MAX}
            required
            defaultValue={state.partySize || "2"}
            aria-describedby={describedBy}
            className="h-11 w-28"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.guestName} className={labelClass}>
            Name <span className="font-normal">(optional)</span>
          </label>
          <Input
            id={ids.guestName}
            name="guestName"
            maxLength={GUEST_NAME_MAX}
            autoComplete="off"
            defaultValue={state.guestName}
            aria-describedby={describedBy}
            className="h-11 sm:w-64"
          />
        </div>
        <Button type="submit" disabled={pending} className="sm:self-end">
          {pending ? "Seating…" : "Seat walk-in"}
        </Button>
      </form>
      {state.message && (
        <p id={ids.error} role="alert" className="font-semibold">
          {state.message}
        </p>
      )}
      <p role="status" className="font-semibold empty:hidden">
        {state.seated}
      </p>
    </section>
  );
}
