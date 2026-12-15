"use client";

import { format } from "date-fns";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/booking";
import type { GuestDetails, SavedGuestDetails, TableHold } from "@/lib/types";

import { GuestFields, useGuestDetails } from "./guest-fields";

type GuestDetailsFormProps = {
  hold: TableHold;
  /** What is held, e.g. "Downtown · Fri 27 Nov · 7:00 pm · 2 guests". */
  summary: string;
  /** Confirms the booking. Errors are the caller's to report. */
  onConfirm: (details: GuestDetails) => Promise<void>;
  /** See {@link useGuestDetails}; tests inject their own. */
  loadSavedDetails?: () => Promise<SavedGuestDetails | null>;
};

/**
 * Second step of booking, shown once a table is held: the guest's details.
 * Validates with the same rules as the server (`validateGuestDetails`),
 * shows each problem under its field and moves focus to the first one.
 * Values survive picking another time, since the guest is the same.
 */
export function GuestDetailsForm({
  hold,
  summary,
  onConfirm,
  loadSavedDetails,
}: GuestDetailsFormProps) {
  const guest = useGuestDetails({ loadSavedDetails });
  const [submitting, setSubmitting] = useState(false);
  const titleId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const details = guest.check();
    if (!details) return;

    setSubmitting(true);
    try {
      await onConfirm(details);
    } finally {
      setSubmitting(false);
    }
  }

  const heldUntil = formatTime(format(hold.expiresAt, "HH:mm"));

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-labelledby={titleId}
      className="flex flex-col gap-5 border-t border-graphite-border pt-6"
    >
      <div className="flex flex-col gap-1.5">
        <h3
          id={titleId}
          className="font-heading text-xl font-bold tracking-heading"
        >
          Your details
        </h3>
        <p className="text-sm font-semibold text-muted-on-graphite">
          {summary}. We&rsquo;re holding this table until {heldUntil}.
        </p>
      </div>

      <GuestFields
        {...guest.fields}
        notesPlaceholder="Allergies, a high chair, an occasion…"
      />

      <Button
        type="submit"
        size="lg"
        disabled={submitting}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {submitting ? "Confirming…" : "Confirm booking"}
      </Button>
    </form>
  );
}
