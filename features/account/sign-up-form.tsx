"use client";

import Link from "next/link";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  GUEST_PASSWORD_MAX,
  GUEST_PASSWORD_MIN,
  GUEST_SIGN_IN_PATH,
} from "@/lib/accounts/rules";
import { GUEST_EMAIL_MAX, GUEST_NAME_MAX } from "@/lib/booking";

import { signUpAction, type SignUpState } from "./actions";
import { hintClass, labelClass } from "./styles";

type SignUpFormProps = {
  /** Handles the attempt: the Server Action by default; tests inject one. */
  action?: (previous: SignUpState, formData: FormData) => Promise<SignUpState>;
};

const initialState: SignUpState = {
  status: "idle",
  message: null,
  name: "",
  email: "",
};

/**
 * Sign-up. Posts to a Server Action, so it works before hydration. Once
 * sent, it's replaced by "check your inbox", whether or not the email
 * already had an account.
 */
export function SignUpForm({ action = signUpAction }: SignUpFormProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const ids = {
    name: useId(),
    email: useId(),
    password: useId(),
    hint: useId(),
    error: useId(),
  };

  if (state.status === "sent") {
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-lg font-semibold">
          {state.message}
        </p>
        <p className={hintClass}>
          Once you&rsquo;ve confirmed it,{" "}
          <Link
            href={GUEST_SIGN_IN_PATH}
            className="font-semibold text-cream underline underline-offset-4"
          >
            sign in
          </Link>
          .
        </p>
      </div>
    );
  }

  const describedBy = state.message ? ids.error : undefined;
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
          aria-describedby={describedBy}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.email} className={labelClass}>
          Email
        </label>
        <Input
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          maxLength={GUEST_EMAIL_MAX}
          defaultValue={state.email}
          aria-describedby={describedBy}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.password} className={labelClass}>
          Password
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
        {pending ? "Creating your account…" : "Create account"}
      </Button>
    </form>
  );
}
