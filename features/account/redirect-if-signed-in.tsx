import { redirect } from "next/navigation";

import { getCurrentGuest } from "@/lib/accounts";
import { ACCOUNT_PATH } from "@/lib/accounts/rules";

/**
 * Sends a guest who is already signed in on to their account. Renders
 * nothing; reads the request, so place it inside `<Suspense>`.
 */
export async function RedirectIfSignedIn() {
  const guest = await getCurrentGuest();
  if (guest?.emailVerified) redirect(ACCOUNT_PATH);
  return null;
}
