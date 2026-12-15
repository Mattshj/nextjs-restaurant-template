"use client";

import { useEffect, useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { validateGuestDetails } from "@/lib/booking";
import type {
  GuestDetails,
  GuestDetailsErrors,
  SavedGuestDetails,
} from "@/lib/types";

import { getSavedGuestDetailsAction } from "./actions";

type Field = keyof GuestDetails;

const fields = ["name", "email", "phone", "notes"] as const;

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const errorClass = "text-sm font-semibold text-tangerine";

type GuestDetailsOptions = {
  /** The rules, the same as the server's. */
  validate?: typeof validateGuestDetails;
  /**
   * A signed-in guest's saved details, or `null`: a Server Action by
   * default; tests inject their own.
   */
  loadSavedDetails?: () => Promise<SavedGuestDetails | null>;
};

/**
 * The state behind {@link GuestFields}, shared by booking a table and
 * ordering for pickup. A signed-in guest's name, email and phone are
 * filled in, but only into fields that are still empty, so nothing typed
 * is ever overwritten.
 */
export function useGuestDetails({
  validate = validateGuestDetails,
  loadSavedDetails = getSavedGuestDetailsAction,
}: GuestDetailsOptions = {}) {
  const [details, setDetails] = useState<GuestDetails>({
    name: "",
    email: "",
    phone: "",
    notes: "",
  });
  const [errors, setErrors] = useState<GuestDetailsErrors>({});
  const baseId = useId();
  const idFor = (field: Field) => `${baseId}-${field}`;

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

  function update(field: Field, value: string) {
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

  /**
   * Validates what's typed and shows each problem under its field.
   *
   * @param focus - whether to move focus to the first problem; `false` when
   *   the form has an earlier one of its own.
   * @returns the trimmed details, or `null` if something is wrong.
   */
  function check({ focus = true } = {}): GuestDetails | null {
    const result = validate(details);
    setErrors(result.errors);
    const firstInvalid = fields.find((field) => result.errors[field]);
    if (!firstInvalid) return result.details;
    if (focus) document.getElementById(idFor(firstInvalid))?.focus();
    return null;
  }

  return { check, fields: { details, errors, idFor, onChange: update } };
}

type GuestFieldsProps = ReturnType<typeof useGuestDetails>["fields"] & {
  notesPlaceholder: string;
};

/** Name, email, phone and special requests. Sits inside `surface-dark`. */
export function GuestFields({
  details,
  errors,
  idFor,
  onChange,
  notesPlaceholder,
}: GuestFieldsProps) {
  const errorIdFor = (field: Field) => `${idFor(field)}-error`;

  /** Props shared by every field: id, value and error state. */
  function fieldProps(field: Field) {
    return {
      id: idFor(field),
      value: details[field],
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": errors[field] ? errorIdFor(field) : undefined,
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
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={idFor("name")} className={labelClass}>
            Name
          </label>
          <Input
            {...fieldProps("name")}
            autoComplete="name"
            onChange={(event) => onChange("name", event.target.value)}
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
            onChange={(event) => onChange("email", event.target.value)}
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
            onChange={(event) => onChange("phone", event.target.value)}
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
          placeholder={notesPlaceholder}
          onChange={(event) => onChange("notes", event.target.value)}
        />
        {errorFor("notes")}
      </div>
    </>
  );
}
