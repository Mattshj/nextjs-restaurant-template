"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getGuestAuth } from "@/lib/accounts";
import { emailForResetToken } from "@/lib/accounts/config";
import {
  ACCOUNT_PATH,
  EMAIL_MISSING_MESSAGE,
  INVALID_RESET_LINK_MESSAGE,
  RESET_LINK_SENT_MESSAGE,
  RESET_REQUEST_MIN_MS,
  TOO_MANY_PASSWORD_RESETS_MESSAGE,
  validateNewPassword,
} from "@/lib/accounts/rules";
import { getClientKey } from "@/lib/client-key";
import { getPasswordResetRateLimiter } from "@/lib/services";

import { field } from "./form-data";

/*
 * Forgotten passwords, for guests who can't sign in. Used as form
 * actions, so both forms work before the page's JavaScript has loaded.
 * Neither says whether an email has an account.
 */

/** What the forgot-password form shows after a request. */
export type ForgotPasswordState = {
  /** `sent` once the guest should check their inbox. */
  status: "idle" | "error" | "sent";
  message: string | null;
  email: string;
};

/** What the reset-password form shows after a failed attempt. */
export type ResetPasswordState = {
  message: string | null;
  /** The link can't be used: offer a new one rather than another try. */
  linkFailed: boolean;
};

/** Runs `work`, then waits until at least `ms` have passed since it began. */
async function takingAtLeast<T>(ms: number, work: () => Promise<T>) {
  const started = Date.now();
  try {
    return await work();
  } finally {
    const left = started + ms - Date.now();
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
  }
}

/**
 * Emails a link to reset the password, if the email has an account.
 * Answers the same either way, and takes at least
 * {@link RESET_REQUEST_MIN_MS} either way: Better Auth does more work for
 * an email with an account (writing the token, queueing the email), which
 * the response time would otherwise give away. Answers about the form or
 * the rate limit reveal nothing, so they stay fast. Counts towards the
 * client's password reset limit.
 */
export async function requestPasswordResetAction(
  _previous: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const typed = field(formData, "email").trim();
  if (!typed) {
    return { status: "error", message: EMAIL_MISSING_MESSAGE, email: "" };
  }
  if (!(await getPasswordResetRateLimiter().consume(await getClientKey()))) {
    return {
      status: "error",
      message: TOO_MANY_PASSWORD_RESETS_MESSAGE,
      email: typed,
    };
  }
  await takingAtLeast(RESET_REQUEST_MIN_MS, async () => {
    try {
      // Without the request's cookies, so a signed-in guest gets the same
      // answer as anyone else.
      await getGuestAuth().api.requestPasswordReset({
        body: { email: typed.toLowerCase() },
      });
    } catch (error) {
      // Only an address Better Auth can't parse; answer as for any other.
      if (!(error instanceof APIError) || error.statusCode >= 500) {
        throw error;
      }
    }
  });
  return { status: "sent", message: RESET_LINK_SENT_MESSAGE, email: typed };
}

/**
 * Sets a new password with the token from a reset link, which ends every
 * session the guest had, then signs them in here and sends them to their
 * account. Expired, used and unknown tokens get one message.
 */
export async function resetPasswordAction(
  _previous: ResetPasswordState,
  formData: FormData,
): Promise<ResetPasswordState> {
  const token = field(formData, "token");
  const password = field(formData, "password");
  const problem = validateNewPassword(
    password,
    field(formData, "confirmPassword"),
  );
  if (problem) return { message: problem, linkFailed: false };

  const auth = getGuestAuth();
  // Resetting answers only "done", so find whose token it is first, to
  // sign them in after.
  const email = token ? await emailForResetToken(auth, token) : null;
  if (!email) return { message: INVALID_RESET_LINK_MESSAGE, linkFailed: true };
  try {
    await auth.api.resetPassword({ body: { newPassword: password, token } });
  } catch (error) {
    // Used or expired since the lookup above.
    if (error instanceof APIError && error.statusCode < 500) {
      return { message: INVALID_RESET_LINK_MESSAGE, linkFailed: true };
    }
    throw error;
  }
  await auth.api.signInEmail({
    body: { email, password },
    headers: await headers(),
  });
  redirect(ACCOUNT_PATH);
}
