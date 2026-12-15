"use client";

import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseReference } from "@/lib/booking";

/** What a guest proves a booking or order is theirs with. */
export type Lookup = { reference: string; email: string };

type LookupFormProps = {
  /** What is being found, as in "Find your booking". */
  noun: "booking" | "order";
  /** The letters people see before the reference. */
  prefix: "HW" | "PU";
  /** Prefills the reference, e.g. from the confirmation screen's link. */
  initialReference?: string;
  /**
   * Looks for it, and shows it once found.
   *
   * @returns why it couldn't be, for the guest, or `null` if it was.
   */
  onFind: (lookup: Lookup) => Promise<string | null>;
};

type Field = keyof Lookup;
type FieldErrors = Partial<Record<Field, string>>;

const fields = ["reference", "email"] as const;

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

/**
 * Finds a booking or a pickup order by reference and email. Checks the
 * reference's format in the browser so typos are caught without a round
 * trip; whether the pair matches anything is the server's to say, with one message for any
 * mismatch so the form can't be used to probe for references.
 */
export function LookupForm({
  noun,
  prefix,
  initialReference = "",
  onFind,
}: LookupFormProps) {
  const [values, setValues] = useState<Lookup>({
    reference: initialReference,
    email: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const usedVerb = noun === "booking" ? "booked" : "ordered";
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

    const reference = parseReference(values.reference, prefix);
    const email = values.email.trim();
    const nextErrors: FieldErrors = {};
    if (!reference) {
      nextErrors.reference = `Enter the 6-character reference from your confirmation, e.g. ${prefix}-7K3Q9P.`;
    }
    if (!email) nextErrors.email = `Enter the email you ${usedVerb} with.`;
    setErrors(nextErrors);
    setFailure(null);
    const firstInvalid = fields.find((field) => nextErrors[field]);
    if (firstInvalid || !reference) {
      document.getElementById(idFor(firstInvalid ?? "reference"))?.focus();
      return;
    }

    setSubmitting(true);
    setFailure(await onFind({ reference, email }));
    setSubmitting(false);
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
          Find your {noun}
        </h2>
        <p className={labelClass}>
          Use the reference from your confirmation and the email you {usedVerb}{" "}
          with.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor={idFor("reference")} className={labelClass}>
            {noun === "booking" ? "Booking" : "Order"} reference
          </label>
          <Input
            {...fieldProps("reference")}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={`${prefix}-XXXXXX`}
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
        {submitting ? `Finding your ${noun}…` : `Find ${noun}`}
      </Button>
    </form>
  );
}
