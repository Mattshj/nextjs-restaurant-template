"use client";

import { useSearchParams } from "next/navigation";

import { ManageOrder } from "./manage-order";

/**
 * The manage-order flow with the reference prefilled from `?reference=`,
 * the link on the order confirmation. The email is never in the URL, so a
 * shared or logged link alone can't open an order. Must sit inside
 * `<Suspense>` (useSearchParams).
 */
export function UrlManageOrder() {
  const reference = useSearchParams().get("reference") ?? "";
  // Keyed so a new reference in the URL starts a fresh lookup.
  return <ManageOrder key={reference} initialReference={reference} />;
}
