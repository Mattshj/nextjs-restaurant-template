"use client";

import { useSearchParams } from "next/navigation";

import { ManageBooking } from "./manage-booking";

/**
 * Manage-booking flow with the reference prefilled from `?reference=`, the
 * link on the booking confirmation. The email is never in the URL, so a
 * shared or logged link alone can't open a booking. Must sit inside
 * `<Suspense>` (useSearchParams).
 */
export function UrlManageBooking() {
  const reference = useSearchParams().get("reference") ?? "";
  // Keyed so a new reference in the URL starts a fresh lookup.
  return <ManageBooking key={reference} initialReference={reference} />;
}
