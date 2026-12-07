"use client";

import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { messageForGuest, parseReference } from "@/lib/booking";
import type {
  BookingLookup,
  ManageBookingService,
  ManagedBooking,
} from "@/lib/types";

type LookupFormProps = {
  /** Prefills the reference, e.g. from the confirmation screen's link. */
  initialReference?: string;
  service: ManageBookingService;
  onFound: (lookup: BookingLookup, booking: ManagedBooking) => void;
};

type Field = keyof BookingLookup;
type FieldErrors = Partial<Record<Field, string>>;

const fields = ["reference", "email"] as const;

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

export const REFERENCE_FORMAT_MESSAGE =
  "Enter the 6-character reference from your confirmation, e.g. HW-7K3Q9P.";
export const EMAIL_MISSING_MESSAGE = "Enter the email you booked with.";

/**
 * Finds a booking by reference and email. Checks the reference's format in
 * the browser so typos are caught without a round trip; whether the pair
 * matches a booking is the server's to say, with one message for any
 * mismatch so the form can't be used to probe for references.
 */
export function LookupForm({
  initialReference = "",
  service,
  onFound,
}: LookupFormProps) {
  const [values, setValues] = useState<BookingLookup>({
    reference: initialReference,
    email: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const baseId = useId();
  const idFor = (field: Field) => `${baseId}-${field}`;
  const errorIdFor = (field: Field) => `${baseId}-${field}-error`;

  function update(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setFailure(null);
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

    const reference = parseReference(values.reference);
    const email = values.email.trim();
    const nextErrors: FieldErrors = {};
    if (!reference) nextErrors.reference = REFERENCE_FORMAT_MESSAGE;
    if (!email) nextErrors.email = EMAIL_MISSING_MESSAGE;
    setErrors(nextErrors);
    setFailure(null);
    const firstInvalid = fields.find((field) => nextErrors[field]);
    if (firstInvalid || !reference) {
      document.getElementById(idFor(firstInvalid ?? "reference"))?.focus();
      return;
    }

    const lookup = { reference, email };
    setSubmitting(true);
    try {
      onFound(lookup, await service.findBooking(lookup));
    } catch (error) {
      setFailure(messageForGuest(error));
    } finally {
      setSubmitting(false);
    }
  }

  function fieldProps(field: Field) {
    return {
      id: idFor(field),
      value: values[field],
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": errors[field] ? errorIdFor(field) : undefined,
      onChange: (event: { target: { value: string } }) =>
        update(field, event.target.value),
    };
  }

  function errorFor(field: Field) {
    return (
      errors[field] && (
        <p id={errorIdFor(field)} className={errorClass}>
          {errors[field]}
        </p>
      )
    );
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-labelledby={`${baseId}-title`}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col gap-1.5">
        <h2
          id={`${baseId}-title`}
          className="font-heading text-2xl font-extrabold tracking-heading"
        >
          Find your booking
        </h2>
        <p className={labelClass}>
          Use the reference from your confirmation and the email you booked
          with.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor={idFor("reference")} className={labelClass}>
            Booking reference
          </label>
          <Input
            {...fieldProps("reference")}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="HW-XXXXXX"
          />
          {errorFor("reference")}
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
          />
          {errorFor("email")}
        </div>
      </div>

      {failure && (
        <p role="alert" className={errorClass}>
          {failure}
        </p>
      )}

      <Button
        type="submit"
        size="lg"
        disabled={submitting}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {submitting ? "Finding your booking…" : "Find booking"}
      </Button>
    </form>
  );
}
