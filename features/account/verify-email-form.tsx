"use client";

import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";

import { verifyEmailAction, type VerifyEmailState } from "./actions";

type VerifyEmailFormProps = {
  /** The token from the link in the email. */
  token: string;
  /** Handles the attempt: the Server Action by default; tests inject one. */
  action?: (
    previous: VerifyEmailState,
    formData: FormData,
  ) => Promise<VerifyEmailState>;
};

const initialState: VerifyEmailState = { message: null };

/**
 * Confirms an email with a button rather than on opening the link, so a
 * mail scanner that follows links can't use the token up. Works before
 * hydration; a success leaves for the account page.
 */
export function VerifyEmailForm({
  token,
  action = verifyEmailAction,
}: VerifyEmailFormProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const errorId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      {state.message && (
        <p
          id={errorId}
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
        aria-describedby={state.message ? errorId : undefined}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Confirming…" : "Confirm my email"}
      </Button>
    </form>
  );
}
