"use client";

import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { SignInState } from "./actions";
import { signInAction } from "./actions";

type SignInFormProps = {
  /** Handles the attempt: the Server Action by default; tests inject one. */
  action?: (previous: SignInState, formData: FormData) => Promise<SignInState>;
};

const labelClass = "text-sm font-semibold text-muted-on-graphite";

const initialState: SignInState = { message: null, email: "" };

/**
 * Staff sign-in. A plain form posting to a Server Action, so it works
 * before hydration. After a failed attempt it keeps the email, clears the
 * password (React resets the form) and says why.
 */
export function SignInForm({ action = signInAction }: SignInFormProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const ids = { email: useId(), password: useId(), error: useId() };
  const invalid = state.message ? true : undefined;
  const describedBy = state.message ? ids.error : undefined;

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
          autoComplete="username"
          defaultValue={state.email}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.password} className={labelClass}>
          Password
        </label>
        <Input
          id={ids.password}
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={invalid}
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
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
