"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuth } from "@/lib/auth";
import {
  INVALID_CREDENTIALS_MESSAGE,
  SIGN_IN_MISSING_MESSAGE,
  STAFF_SIGN_IN_PATH,
  TOO_MANY_SIGN_IN_ATTEMPTS_MESSAGE,
} from "@/lib/auth/rules";
import { getSignInRateLimiter } from "@/lib/services";
import { getClientKey } from "@/lib/client-key";

/** What the sign-in form shows after an attempt. */
export type SignInState = {
  /** Why the attempt failed; `null` before the first attempt. */
  message: string | null;
  /** The email as typed, so it doesn't have to be typed again. */
  email: string;
};

/**
 * Signs a member of staff in and sends them to the host dashboard. Used as
 * a form action, so it works before the page's JavaScript has loaded.
 *
 * Every attempt, right or wrong, counts towards the client's sign-in
 * limit. An unknown email and a wrong password get the same message.
 */
export async function signInAction(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = formData.get("email");
  const password = formData.get("password");
  const typed = typeof email === "string" ? email.trim() : "";
  if (!typed || typeof password !== "string" || !password) {
    return { message: SIGN_IN_MISSING_MESSAGE, email: typed };
  }

  if (!(await getSignInRateLimiter().consume(await getClientKey()))) {
    return { message: TOO_MANY_SIGN_IN_ATTEMPTS_MESSAGE, email: typed };
  }

  try {
    await getAuth().api.signInEmail({
      body: { email: typed.toLowerCase(), password },
      headers: await headers(),
    });
  } catch (error) {
    // Wrong password, unknown email, or an email Better Auth can't parse.
    if (error instanceof APIError && error.statusCode < 500) {
      return { message: INVALID_CREDENTIALS_MESSAGE, email: typed };
    }
    throw error;
  }
  redirect("/host");
}

/** Ends this browser's staff session and returns to the sign-in page. */
export async function signOutAction(): Promise<void> {
  await getAuth().api.signOut({ headers: await headers() });
  redirect(STAFF_SIGN_IN_PATH);
}
