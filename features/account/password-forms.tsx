"use client";

import Link from "next/link";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FORGOT_PASSWORD_PATH,
  GUEST_PASSWORD_MAX,
  GUEST_PASSWORD_MIN,
} from "@/lib/accounts/rules";

import {
  requestPasswordResetAction,
  resetPasswordAction,
  type ForgotPasswordState,
  type ResetPasswordState,
} from "./password-actions";
import { hintClass, labelClass } from "./styles";

const linkClass = "font-semibold text-cream underline underline-offset-4";

type ForgotPasswordFormProps = {
  /** Handles the request: the Server Action by default; tests inject one. */
  action?: (
    previous: ForgotPasswordState,
    formData: FormData,
  ) => Promise<ForgotPasswordState>;
};

const forgotInitial: ForgotPasswordState = {
  status: "idle",
  message: null,
  email: "",
};

/**
 * Asks for a password reset link. The answer is the same whether or not
 * the email has an account. Works before hydration.
 */
export function ForgotPasswordForm({
  action = requestPasswordResetAction,
}: ForgotPasswordFormProps) {
  const [state, formAction, pending] = useActionState(action, forgotInitial);
  const ids = { email: useId(), message: useId() };

  if (state.status === "sent") {
    return (
      <p role="status" className="text-lg font-semibold">
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.email} className={labelClass}>
          Email
        </label>
        <Input
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.email}
          aria-invalid={state.message ? true : undefined}
          aria-describedby={state.message ? ids.message : undefined}
        />
      </div>

      {state.message && (
        <p
          id={ids.message}
          role="alert"
          className="text-sm font-semibold text-tangerine"
        >
          {state.message}
        </p>
      )}

      <Button
        type="submit"
        size="lg"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Sending…" : "Email me a link"}
      </Button>
    </form>
  );
}

type ResetPasswordFormProps = {
  /** The token from the link in the email. */
  token: string;
  /** Handles the attempt: the Server Action by default; tests inject one. */
  action?: (
    previous: ResetPasswordState,
    formData: FormData,
  ) => Promise<ResetPasswordState>;
};

const resetInitial: ResetPasswordState = { message: null, linkFailed: false };

/**
 * Sets a new password with the token from a reset link. Works before
 * hydration; a success signs the guest in and leaves for their account.
 * Once the link has failed, it offers a new one instead.
 */
export function ResetPasswordForm({
  token,
  action = resetPasswordAction,
}: ResetPasswordFormProps) {
  const [state, formAction, pending] = useActionState(action, resetInitial);
  const ids = {
    password: useId(),
    confirm: useId(),
    hint: useId(),
    error: useId(),
  };

  if (state.linkFailed) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-lg font-semibold">
          {state.message}
        </p>
        <p>
          <Link href={FORGOT_PASSWORD_PATH} className={linkClass}>
            Ask for a new link
          </Link>
        </p>
      </div>
    );
  }

  const describedBy = state.message ? ids.error : undefined;
  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.password} className={labelClass}>
          New password
        </label>
        <p id={ids.hint} className={hintClass}>
          {GUEST_PASSWORD_MIN} to {GUEST_PASSWORD_MAX} characters.
        </p>
        <Input
          id={ids.password}
          name="password"
          type="password"
          autoComplete="new-password"
          maxLength={GUEST_PASSWORD_MAX}
          aria-describedby={
            describedBy ? `${ids.hint} ${describedBy}` : ids.hint
          }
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
          aria-describedby={describedBy}
        />
      </div>

      {state.message && (
        <p
          id={ids.error}
          role="alert"
          className="text-sm font-semibold text-tangerine"
        >
          {state.message}
        </p>
      )}

      <Button
        type="submit"
        size="lg"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Saving…" : "Set new password"}
      </Button>
    </form>
  );
}
