"use client";

import { format } from "date-fns";
import { useEffect, useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatTime, validateGuestDetails } from "@/lib/booking";
import type {
  GuestDetails,
  GuestDetailsErrors,
  SavedGuestDetails,
  TableHold,
} from "@/lib/types";

import { getSavedGuestDetailsAction } from "./actions";

type GuestDetailsFormProps = {
  hold: TableHold;
  /** What is held, e.g. "Downtown · Fri 27 Nov · 7:00 pm · 2 guests". */
  summary: string;
  /** Confirms the booking. Errors are the caller's to report. */
  onConfirm: (details: GuestDetails) => Promise<void>;
  /**
   * A signed-in guest's saved details, or `null`: a Server Action by
   * default; tests inject their own.
   */
  loadSavedDetails?: () => Promise<SavedGuestDetails | null>;
};

const fields = ["name", "email", "phone", "notes"] as const;

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

/**
 * Second step of booking, shown once a table is held: the guest's details.
 * Validates with the same rules as the server (`validateGuestDetails`),
 * shows each problem under its field and moves focus to the first one.
 * Values survive picking another time, since the guest is the same.
 * A signed-in guest's name, email and phone are filled in, but only into
 * fields that are still empty, so nothing typed is ever overwritten.
 */
export function GuestDetailsForm({
  hold,
  summary,
  onConfirm,
  loadSavedDetails = getSavedGuestDetailsAction,
}: GuestDetailsFormProps) {
  const [details, setDetails] = useState<GuestDetails>({
    name: "",
    email: "",
    phone: "",
    notes: "",
  });
  const [errors, setErrors] = useState<GuestDetailsErrors>({});

  useEffect(() => {
    let current = true;
    loadSavedDetails()
      .then((saved) => {
        if (!current || !saved) return;
        setDetails((typed) => ({
          ...typed,
          name: typed.name || saved.name,
          email: typed.email || saved.email,
          phone: typed.phone || saved.phone,
        }));
      })
      // Filling in is a convenience: without it the guest types as usual.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [loadSavedDetails]);
  const [submitting, setSubmitting] = useState(false);
  const baseId = useId();
  const idFor = (field: keyof GuestDetails) => `${baseId}-${field}`;
  const errorIdFor = (field: keyof GuestDetails) => `${baseId}-${field}-error`;

  function update(field: keyof GuestDetails, value: string) {
    setDetails((current) => ({ ...current, [field]: value }));
    // A fixed field shouldn't keep its old complaint.
    if (errors[field]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const result = validateGuestDetails(details);
    setErrors(result.errors);
    const firstInvalid = fields.find((field) => result.errors[field]);
    if (firstInvalid) {
      document.getElementById(idFor(firstInvalid))?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await onConfirm(result.details);
    } finally {
      setSubmitting(false);
    }
  }

  /** Props shared by every field: id, value and error state. */
  function fieldProps(field: keyof GuestDetails) {
    return {
      id: idFor(field),
      value: details[field],
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": errors[field] ? errorIdFor(field) : undefined,
    };
  }

  function errorFor(field: keyof GuestDetails) {
    return (
      errors[field] && (
        <p id={errorIdFor(field)} className={errorClass}>
          {errors[field]}
        </p>
      )
    );
  }

  const heldUntil = formatTime(format(hold.expiresAt, "HH:mm"));

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-labelledby={`${baseId}-title`}
      className="flex flex-col gap-5 border-t border-graphite-border pt-6"
    >
      <div className="flex flex-col gap-1.5">
        <h3
          id={`${baseId}-title`}
          className="font-heading text-xl font-bold tracking-heading"
        >
          Your details
        </h3>
        <p className={labelClass}>
          {summary}. We&rsquo;re holding this table until {heldUntil}.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={idFor("name")} className={labelClass}>
            Name
          </label>
          <Input
            {...fieldProps("name")}
            autoComplete="name"
            onChange={(event) => update("name", event.target.value)}
          />
          {errorFor("name")}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={idFor("email")} className={labelClass}>
            Email
          </label>
          <Input
            {...fieldProps("email")}
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            onChange={(event) => update("email", event.target.value)}
          />
          {errorFor("email")}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={idFor("phone")} className={labelClass}>
            Phone
          </label>
          <Input
            {...fieldProps("phone")}
            type="tel"
            autoComplete="tel"
            onChange={(event) => update("phone", event.target.value)}
          />
          {errorFor("phone")}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={idFor("notes")} className={labelClass}>
          Special requests (optional)
        </label>
        <Textarea
          {...fieldProps("notes")}
          placeholder="Allergies, a high chair, an occasion…"
          onChange={(event) => update("notes", event.target.value)}
        />
        {errorFor("notes")}
      </div>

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
