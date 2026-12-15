"use client";

import { useSyncExternalStore, type ComponentProps } from "react";

import { Button } from "@/components/ui/button";

const neverChanges = () => () => {};

/** Whether the page has hydrated, so forms are handled in the browser. */
function useHydrated() {
  return useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
}

/**
 * The submit button of a form that posts to a Server Action and shows what
 * came of it on the same page. It waits for hydration: a form posted
 * before then gets a blank page, because Next.js (16.4) answers it with
 * only the dynamic part of a partially prerendered page.
 *
 * Forms that send a `GET` and actions that always redirect don't need it.
 */
export function SubmitButton({
  disabled,
  ...props
}: Omit<ComponentProps<typeof Button>, "type" | "asChild">) {
  const hydrated = useHydrated();
  return <Button {...props} type="submit" disabled={!hydrated || disabled} />;
}
