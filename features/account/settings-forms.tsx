"use client";

import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  GUEST_PASSWORD_MAX,
  GUEST_PASSWORD_MIN,
  GUEST_PHONE_MAX,
  type GuestPreferences,
} from "@/lib/accounts/rules";
import {
  GUEST_NAME_MAX,
  PARTY_SIZE_MAX,
  PARTY_SIZE_MIN,
  formatPartySize,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";

import {
  changePasswordAction,
  deleteAccountAction,
  updatePreferencesAction,
  updateProfileAction,
  type ChangePasswordState,
  type DeleteAccountState,
  type PreferencesState,
  type ProfileState,
} from "./settings-actions";
import { hintClass, labelClass } from "./styles";

/*
 * The forms on a guest's settings page. Each posts to a Server Action, so
 * it works before hydration, and says what happened in the form itself.
 */

/** A form's outcome: a status when it worked, an alert when it didn't. */
function Outcome({
  id,
  ok,
  message,
}: {
  id: string;
  ok: boolean;
  message: string | null;
}) {
  if (!message) return null;
  return (
    <p
      id={id}
      role={ok ? "status" : "alert"}
      className={
        ok ? "text-sm font-semibold" : "text-sm font-semibold text-tangerine"
      }
    >
      {message}
    </p>
  );
}

type ProfileFormProps = {
  /** The guest's details now. */
  name: string;
  phone: string | null;
  /** Saves them: the Server Action by default; tests inject one. */
  action?: (
    previous: ProfileState,
    formData: FormData,
  ) => Promise<ProfileState>;
};

/** The guest's name and phone. */
export function ProfileForm({
  name,
  phone,
  action = updateProfileAction,
}: ProfileFormProps) {
  const [state, formAction, pending] = useActionState(action, {
    status: "idle",
    message: null,
    name,
    phone: phone ?? "",
  });
  const ids = { name: useId(), phone: useId(), hint: useId(), out: useId() };
  const error = state.status === "error" ? ids.out : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.name} className={labelClass}>
          Name
        </label>
        <Input
          id={ids.name}
          name="name"
          autoComplete="name"
          maxLength={GUEST_NAME_MAX}
          defaultValue={state.name}
          aria-describedby={error}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.phone} className={labelClass}>
          Phone
        </label>
        <p id={ids.hint} className={hintClass}>
          Optional.
        </p>
        <Input
          id={ids.phone}
          name="phone"
          type="tel"
          autoComplete="tel"
          maxLength={GUEST_PHONE_MAX}
          defaultValue={state.phone}
          aria-describedby={error ? `${ids.hint} ${error}` : ids.hint}
        />
      </div>

      <Outcome
        id={ids.out}
        ok={state.status === "saved"}
        message={state.message}
      />

      <Button
        type="submit"
        size="lg"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Saving…" : "Save details"}
      </Button>
    </form>
  );
}

type ChangePasswordFormProps = {
  /** Handles the change: the Server Action by default; tests inject one. */
  action?: (
    previous: ChangePasswordState,
    formData: FormData,
  ) => Promise<ChangePasswordState>;
};

/** Changes the password, given the current one. */
export function ChangePasswordForm({
  action = changePasswordAction,
}: ChangePasswordFormProps) {
  const [state, formAction, pending] = useActionState(action, {
    status: "idle",
    message: null,
  });
  const ids = {
    current: useId(),
    next: useId(),
    confirm: useId(),
    hint: useId(),
    out: useId(),
  };
  const error = state.status === "error" ? ids.out : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.current} className={labelClass}>
          Current password
        </label>
        <Input
          id={ids.current}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          aria-describedby={error}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.next} className={labelClass}>
          New password
        </label>
        <p id={ids.hint} className={hintClass}>
          {GUEST_PASSWORD_MIN} to {GUEST_PASSWORD_MAX} characters.
        </p>
        <Input
          id={ids.next}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          maxLength={GUEST_PASSWORD_MAX}
          aria-describedby={error ? `${ids.hint} ${error}` : ids.hint}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.confirm} className={labelClass}>
          Confirm new password
        </label>
        <Input
          id={ids.confirm}
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          maxLength={GUEST_PASSWORD_MAX}
          aria-describedby={error}
        />
      </div>

      <Outcome
        id={ids.out}
        ok={state.status === "saved"}
        message={state.message}
      />

      <Button
        type="submit"
        size="lg"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Changing…" : "Change password"}
      </Button>
    </form>
  );
}

type DeleteAccountFormProps = {
  /** Handles the deletion: the Server Action by default; tests inject one. */
  action?: (
    previous: DeleteAccountState,
    formData: FormData,
  ) => Promise<DeleteAccountState>;
};

/** Deletes the account, given the password. */
export function DeleteAccountForm({
  action = deleteAccountAction,
}: DeleteAccountFormProps) {
  const [state, formAction, pending] = useActionState(action, {
    message: null,
  });
  const ids = { password: useId(), error: useId() };
  const error = state.message ? ids.error : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.password} className={labelClass}>
          Password
        </label>
        <Input
          id={ids.password}
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={error ? true : undefined}
          aria-describedby={error}
        />
      </div>

      <Outcome id={ids.error} ok={false} message={state.message} />

      <Button
        type="submit"
        variant="outline"
        size="lg"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Deleting…" : "Delete my account"}
      </Button>
    </form>
  );
}

/** A native select, styled like the other fields, so it works pre-hydration. */
const selectClass =
  "h-13 w-full rounded-lg bg-background px-3.5 text-base font-medium text-foreground sm:max-w-xs";

type PreferencesFormProps = {
  /** The guest's preferences now. */
  preferences: GuestPreferences;
  /** Saves them: the Server Action by default; tests inject one. */
  action?: (
    previous: PreferencesState,
    formData: FormData,
  ) => Promise<PreferencesState>;
};

/** Reminder emails, and where and for how many the booking form starts. */
export function PreferencesForm({
  preferences,
  action = updatePreferencesAction,
}: PreferencesFormProps) {
  const [state, formAction, pending] = useActionState(action, {
    status: "idle",
    message: null,
  });
  const ids = {
    reminders: useId(),
    remindersHint: useId(),
    party: useId(),
    location: useId(),
    out: useId(),
  };
  const partySizes = Array.from(
    { length: PARTY_SIZE_MAX - PARTY_SIZE_MIN + 1 },
    (_, index) => PARTY_SIZE_MIN + index,
  );

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <input
          id={ids.reminders}
          name="reminderEmails"
          type="checkbox"
          value="on"
          defaultChecked={preferences.reminderEmails}
          aria-describedby={ids.remindersHint}
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.reminders} className="font-semibold">
            Email me a reminder the day before a booking
          </label>
          <p id={ids.remindersHint} className={hintClass}>
            For every booking made with your email.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.party} className={labelClass}>
          Usual party size
        </label>
        <select
          id={ids.party}
          name="defaultPartySize"
          defaultValue={preferences.defaultPartySize?.toString() ?? ""}
          className={selectClass}
        >
          <option value="">No preference</option>
          {partySizes.map((size) => (
            <option key={size} value={size}>
              {formatPartySize(size)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.location} className={labelClass}>
          Favourite location
        </label>
        <select
          id={ids.location}
          name="favouriteLocationId"
          defaultValue={preferences.favouriteLocationId ?? ""}
          className={selectClass}
        >
          <option value="">No preference</option>
          {locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </select>
      </div>

      <Outcome
        id={ids.out}
        ok={state.status === "saved"}
        message={state.message}
      />

      <Button
        type="submit"
        size="lg"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Saving…" : "Save preferences"}
      </Button>
    </form>
  );
}
