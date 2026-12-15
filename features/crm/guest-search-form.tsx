"use client";

import Form from "next/form";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  GUEST_DIRECTORY_PATH,
  GUEST_QUERY_MAX,
  parseGuestQuery,
} from "@/lib/crm/rules";

/**
 * Searches the guest directory: a GET form to `/host/guests?q=`, so it
 * works without JavaScript and every search can be bookmarked; with it,
 * `next/form` navigates on the client and keeps the form mounted. The
 * field shows the URL's search, read by {@link QueryFromUrl} inside
 * `<Suspense>`: only that reader waits for the URL, never the form, so
 * the page around it stays prerendered and what's being typed is kept.
 */
export function GuestSearchForm() {
  const [query, setQuery] = useState("");

  return (
    <Form
      action={GUEST_DIRECTORY_PATH}
      role="search"
      aria-label="Guests"
      className="flex flex-col gap-2"
    >
      <Suspense fallback={null}>
        <QueryFromUrl onQuery={setQuery} />
      </Suspense>
      <label htmlFor="guest-search" className="text-sm font-semibold">
        Search guests
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="guest-search"
          type="search"
          name="q"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={GUEST_QUERY_MAX}
          autoComplete="off"
          aria-describedby="guest-search-hint"
          className="h-11 min-w-0 flex-1 border border-muted-foreground bg-card sm:max-w-md"
        />
        <Button type="submit">Search</Button>
      </div>
      <p id="guest-search-hint" className="text-sm text-muted-foreground">
        A name, email, phone number or booking reference.
      </p>
    </Form>
  );
}

/**
 * Reports the URL's `?q=` whenever it changes: on hydration, after a
 * search, or going back. Renders nothing.
 */
function QueryFromUrl({ onQuery }: { onQuery: (query: string) => void }) {
  const query = parseGuestQuery(useSearchParams().get("q"));

  useEffect(() => {
    onQuery(query);
  }, [query, onQuery]);

  return null;
}
