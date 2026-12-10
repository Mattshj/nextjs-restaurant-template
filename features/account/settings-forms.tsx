"use client";

import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  GUEST_PASSWORD_MAX,
  GUEST_PASSWORD_MIN,
  GUEST_PHONE_MAX,
} from "@/lib/accounts/rules";
import { GUEST_NAME_MAX } from "@/lib/booking";

import {
  changePasswordAction,
  deleteAccountAction,
  updateProfileAction,
  type ChangePasswordState,
  type DeleteAccountState,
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
