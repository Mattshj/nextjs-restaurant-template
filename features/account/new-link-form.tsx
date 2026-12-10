"use client";

import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { requestNewLinkAction, type NewLinkState } from "./actions";
import { labelClass } from "./styles";

type NewLinkFormProps = {
  /** Handles the request: the Server Action by default; tests inject one. */
  action?: (
    previous: NewLinkState,
    formData: FormData,
  ) => Promise<NewLinkState>;
};

const initialState: NewLinkState = { status: "idle", message: null, email: "" };

/**
 * Asks for a new verification link. The answer is the same whether or not
 * the email has an account waiting to be confirmed.
 */
export function NewLinkForm({
  action = requestNewLinkAction,
}: NewLinkFormProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const ids = { email: useId(), message: useId() };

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
          aria-describedby={state.message ? ids.message : undefined}
        />
      </div>

      {state.message && (
        <p
          id={ids.message}
          role={state.status === "sent" ? "status" : "alert"}
          className={
            state.status === "sent"
              ? "text-sm font-semibold"
              : "text-sm font-semibold text-tangerine"
          }
        >
          {state.message}
        </p>
      )}

      <Button
        type="submit"
        size="lg"
        variant="outline"
        disabled={pending}
        className="w-full font-bold sm:w-auto sm:self-start"
      >
        {pending ? "Sending…" : "Send a new link"}
      </Button>
    </form>
  );
}
