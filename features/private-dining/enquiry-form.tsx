"use client";

import { ChevronDownIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getSavedGuestDetailsAction } from "@/features/booking/actions";
import {
  GUEST_EMAIL_MAX,
  GUEST_NAME_MAX,
  messageForGuest,
  toIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import {
  ENQUIRY_BUDGET_MAX,
  ENQUIRY_FIELDS,
  ENQUIRY_MESSAGE_MAX,
  ENQUIRY_OCCASION_MAX,
  ENQUIRY_PHONE_MAX,
  validateEnquiry,
  type EnquiryErrors,
  type EnquiryField,
  type EnquiryFields,
} from "@/lib/enquiries/rules";
import type { LocationId, SavedGuestDetails } from "@/lib/types";
import { cn } from "@/lib/utils";

import { sendEnquiryAction, type SendEnquiryResult } from "./actions";
import { EnquirySent } from "./enquiry-sent";

type EnquiryFormProps = {
  /** Sends the enquiry: the Server Action by default; tests inject one. */
  action?: (fields: EnquiryFields) => Promise<SendEnquiryResult>;
  /**
   * A signed-in guest's saved details, or `null`: a Server Action by
   * default; tests inject their own.
   */
  loadSavedDetails?: () => Promise<SavedGuestDetails | null>;
};

/** The room with private dining, so the one most enquiries are for. */
const PRIVATE_DINING_LOCATION: LocationId = "old-town";

/** `idle` until there's something to show. */
type EnquiryFormState = { status: "idle" } | SendEnquiryResult;

const idle: EnquiryFormState = { status: "idle" };

const neverChanges = () => () => {};

/** Whether this is running in the browser, with the form's handlers attached. */
function useHydrated() {
  return useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
}

const labelClass = "text-sm font-semibold text-muted-on-graphite";
const legendClass = "font-heading text-xl font-bold tracking-heading";

/** A native select, styled like the other fields. */
const selectClass =
  "h-13 w-full appearance-none rounded-lg bg-background pr-10 pl-3.5 text-base font-medium text-foreground aria-invalid:ring-2 aria-invalid:ring-primary";

/** The form as typed. */
function readFields(form: HTMLFormElement): EnquiryFields {
  const data = new FormData(form);
  return Object.fromEntries(
    ENQUIRY_FIELDS.map((name) => [name, String(data.get(name) ?? "")]),
  ) as EnquiryFields;
}

/**
 * The private dining enquiry form, replaced by a confirmation once sent.
 *
 * The server's rules run in the browser first (`validateEnquiry`); each
 * problem is shown under its field, with focus on the first, and a failed
 * request keeps what was typed. A signed-in guest's name, email and phone are
 * filled in, but only where they're still empty.
 *
 * Fields can be typed into as soon as the page shows, but the button waits
 * for hydration: a form posted without it gets no answer. Next.js (16.4)
 * replies to one on a partially prerendered page without the page's static
 * part, so the guest would see a blank page with their enquiry sent.
 */
export function EnquiryForm({
  action = sendEnquiryAction,
  loadSavedDetails = getSavedGuestDetailsAction,
}: EnquiryFormProps) {
  const [state, setState] = useState(idle);
  const [sending, setSending] = useState(false);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const baseId = useId();
  const idFor = (name: EnquiryField) => `${baseId}-${name}`;

  const errors = state.status === "error" ? state.errors : {};
  const message = state.status === "error" ? state.message : null;
  const sent = state.status === "sent";

  useEffect(() => {
    if (sent) return;
    let current = true;
    loadSavedDetails()
      .then((saved) => {
        if (!current || !saved) return;
        for (const name of ["name", "email", "phone"] as const) {
          const input = formRef.current?.elements.namedItem(name);
          if (input instanceof HTMLInputElement && !input.value) {
            input.value = saved[name];
          }
        }
      })
      // Filling in is a convenience: without it the guest types as usual.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [loadSavedDetails, sent]);

  /** Shows what to fix and moves to the first field that needs it. */
  function showErrors(form: HTMLFormElement, next: EnquiryFormState) {
    setState(next);
    if (next.status !== "error") return;
    const first = ENQUIRY_FIELDS.find((name) => next.errors[name]);
    const input = first && form.elements.namedItem(first);
    if (input instanceof HTMLElement) input.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const typed = readFields(form);
    const failed = (
      failedErrors: EnquiryErrors,
      failure: string | null = null,
    ): EnquiryFormState => ({
      status: "error",
      errors: failedErrors,
      message: failure,
    });

    const checked = validateEnquiry(typed, toIsoDate(new Date()));
    if (checked.errors) {
      showErrors(form, failed(checked.errors));
      return;
    }

    setSending(true);
    try {
      showErrors(form, await action(typed));
    } catch (error) {
      setState(failed({}, messageForGuest(error)));
    } finally {
      setSending(false);
    }
  }

  /** A field being fixed shouldn't keep its old complaint. */
  function clearError(event: FormEvent<HTMLFormElement>) {
    const { name } = event.target as HTMLInputElement;
    if (state.status !== "error" || !errors[name as EnquiryField]) return;
    const remaining = { ...errors };
    delete remaining[name as EnquiryField];
    setState({ ...state, errors: remaining });
  }

  if (state.status === "sent") {
    return (
      <EnquirySent
        enquiry={state.enquiry}
        onSendAnother={() => setState(idle)}
      />
    );
  }

  /** A label, its field and, under it, what to fix. */
  function field(
    name: EnquiryField,
    label: ReactNode,
    render: (props: {
      id: string;
      name: EnquiryField;
      "aria-invalid"?: true;
      "aria-describedby"?: string;
    }) => ReactNode,
    {
      hint,
      optional = false,
      className,
    }: { hint?: ReactNode; optional?: boolean; className?: string } = {},
  ) {
    const error = errors[name];
    const hintId = `${idFor(name)}-hint`;
    const errorId = `${idFor(name)}-error`;
    const describedBy = [hint && hintId, error && errorId]
      .filter(Boolean)
      .join(" ");
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        <label htmlFor={idFor(name)} className={labelClass}>
          {label}
          {optional && " (optional)"}
        </label>
        {render({
          id: idFor(name),
          name,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": describedBy || undefined,
        })}
        {hint && (
          <p id={hintId} className="text-sm text-muted-on-graphite">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} className="text-sm font-semibold text-tangerine">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={submit}
      onChange={clearError}
      aria-label="Private dining enquiry"
      className="flex flex-col gap-10"
    >
      <fieldset className="flex min-w-0 flex-col gap-5">
        <legend className={cn(legendClass, "mb-5")}>The event</legend>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          {field("date", "Date", (props) => (
            <Input {...props} type="date" required />
          ))}
          {field("partySize", "Group size", (props) => (
            <Input
              {...props}
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              required
            />
          ))}
          {field(
            "locationId",
            "Location",
            (props) => (
              <div className="relative">
                <select
                  {...props}
                  defaultValue={PRIVATE_DINING_LOCATION}
                  className={selectClass}
                >
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
              </div>
            ),
            {
              hint: "Old Town is our room with private dining. Ask about another and we’ll say what’s possible.",
            },
          )}
          {field(
            "budget",
            "Budget",
            (props) => (
              <Input
                {...props}
                autoComplete="off"
                maxLength={ENQUIRY_BUDGET_MAX}
              />
            ),
            {
              optional: true,
              hint: "In total or per person, as rough as you like.",
            },
          )}
          {field(
            "occasion",
            "Occasion",
            (props) => (
              <Input
                {...props}
                autoComplete="off"
                maxLength={ENQUIRY_OCCASION_MAX}
                placeholder="A birthday, a work dinner…"
              />
            ),
            { optional: true, className: "sm:col-span-2" },
          )}
          {field(
            "message",
            "Anything else",
            (props) => (
              <Textarea {...props} rows={4} className="min-h-32" />
            ),
            {
              optional: true,
              className: "sm:col-span-2",
              hint: `Timings, allergies, access needs. Up to ${ENQUIRY_MESSAGE_MAX} characters.`,
            },
          )}
        </div>
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-5">
        <legend className={cn(legendClass, "mb-5")}>Your details</legend>
        <div className="grid items-start gap-5 sm:grid-cols-2">
          {field(
            "name",
            "Name",
            (props) => (
              <Input
                {...props}
                autoComplete="name"
                maxLength={GUEST_NAME_MAX}
                required
              />
            ),
            { className: "sm:col-span-2" },
          )}
          {field("email", "Email", (props) => (
            <Input
              {...props}
              type="email"
              autoComplete="email"
              maxLength={GUEST_EMAIL_MAX}
              placeholder="name@example.com"
              required
            />
          ))}
          {field(
            "phone",
            "Phone",
            (props) => (
              <Input
                {...props}
                type="tel"
                autoComplete="tel"
                maxLength={ENQUIRY_PHONE_MAX}
              />
            ),
            { optional: true },
          )}
        </div>
      </fieldset>

      <div className="flex flex-col gap-4">
        {message && (
          <p role="alert" className="text-sm font-semibold text-tangerine">
            {message}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          disabled={!hydrated || sending}
          className="w-full font-bold sm:w-auto sm:self-start"
        >
          {sending ? "Sending…" : "Send enquiry"}
        </Button>
        <noscript>
          <p className="text-sm text-muted-on-graphite">
            Sending an enquiry needs JavaScript. Please turn it on and reload
            the page.
          </p>
        </noscript>
      </div>
    </form>
  );
}
