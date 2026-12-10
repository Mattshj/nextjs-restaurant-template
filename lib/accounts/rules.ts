/** Guest account rules and messages, shared by the server and the UI. */

import { GUEST_EMAIL_MAX, GUEST_NAME_MAX } from "@/lib/booking";

/** Where guests sign in, sign up, confirm their email and see their account. */
export const GUEST_SIGN_IN_PATH = "/sign-in";
export const GUEST_SIGN_UP_PATH = "/sign-up";
export const VERIFY_EMAIL_PATH = "/verify-email";
export const ACCOUNT_PATH = "/account";

/** Prefixes the guest session cookie, so it can't be mistaken for staff's. */
export const GUEST_COOKIE_PREFIX = "hw-guest";

/** Guests stay signed in for 30 days, extended at most once a day. */
export const GUEST_SESSION_DAYS = 30;

/** How long the link in an `account_verification` email works. */
export const VERIFICATION_LINK_HOURS = 1;

/** {@link VERIFICATION_LINK_HOURS}, in words. */
export const VERIFICATION_LINK_LIFETIME =
  VERIFICATION_LINK_HOURS === 1 ? "1 hour" : `${VERIFICATION_LINK_HOURS} hours`;

/** How long the link in a `password_reset` email works. */
export const PASSWORD_RESET_LINK_MINUTES = 30;

/** Long enough to resist guessing; the upper bound keeps hashing cheap. */
export const GUEST_PASSWORD_MIN = 12;
export const GUEST_PASSWORD_MAX = 128;

/**
 * Requests that email someone, per client and window: signing up and
 * asking for a new verification link share this limit, so a script can't
 * flood an inbox.
 */
export const ACCOUNT_EMAILS_PER_WINDOW = 5;
export const ACCOUNT_EMAIL_WINDOW_MINUTES = 60;

/** Guest sign-in attempts per client and window, right or wrong. */
export const GUEST_SIGN_IN_ATTEMPTS_PER_WINDOW = 10;
export const GUEST_SIGN_IN_ATTEMPT_WINDOW_MINUTES = 15;

export const CHECK_INBOX_MESSAGE = `Check your inbox: we've sent a link to confirm your email. It works for ${VERIFICATION_LINK_LIFETIME}.`;
export const SIGN_UP_MISSING_MESSAGE = "Enter your name, email and a password.";
export const TOO_MANY_ACCOUNT_EMAILS_MESSAGE =
  "We've sent several emails from here recently. Please wait an hour and try again.";

// One message for an unknown email and a wrong password, so the form
// doesn't reveal who has an account.
export const GUEST_INVALID_CREDENTIALS_MESSAGE =
  "That email and password don't match an account.";
export const GUEST_SIGN_IN_MISSING_MESSAGE = "Enter your email and password.";
export const TOO_MANY_GUEST_SIGN_IN_ATTEMPTS_MESSAGE =
  "Too many sign-in attempts. Please wait 15 minutes and try again.";
// Only reached with the right password, so it reveals nothing new.
export const EMAIL_NOT_CONFIRMED_MESSAGE = `Confirm your email first. We've sent you a new link; it works for ${VERIFICATION_LINK_LIFETIME}.`;
export const EMAIL_NOT_CONFIRMED_NO_RESEND_MESSAGE =
  "Confirm your email first, with the link we sent you.";

export const INVALID_VERIFICATION_LINK_MESSAGE =
  "That link has expired or isn't valid. Ask for a new one below.";
export const NEW_LINK_SENT_MESSAGE = `If that email has an account waiting to be confirmed, we've sent a new link. It works for ${VERIFICATION_LINK_LIFETIME}.`;
export const NEW_LINK_MISSING_MESSAGE = "Enter your email address.";

/** A new guest's details, as typed. */
export type NewGuest = { name: string; email: string; password: string };

/**
 * Checks a new guest's details, in the form's terms.
 *
 * @returns the details trimmed, with the email in lower case, or the
 *   first problem as a message for the guest.
 */
export function validateNewGuest(
  input: NewGuest,
): { guest: NewGuest; error?: undefined } | { error: string } {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const { password } = input;
  if (!name || !email || !password) return { error: SIGN_UP_MISSING_MESSAGE };
  if (name.length > GUEST_NAME_MAX) {
    return {
      error: `Use ${GUEST_NAME_MAX} characters or fewer for your name.`,
    };
  }
  if (
    email.length > GUEST_EMAIL_MAX ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return { error: "Enter an email address like name@example.com." };
  }
  if (
    password.length < GUEST_PASSWORD_MIN ||
    password.length > GUEST_PASSWORD_MAX
  ) {
    return {
      error: `Choose a password of ${GUEST_PASSWORD_MIN} to ${GUEST_PASSWORD_MAX} characters.`,
    };
  }
  return { guest: { name, email, password } };
}
