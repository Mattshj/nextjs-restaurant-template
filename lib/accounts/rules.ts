/** Guest account rules and messages, shared by the server and the UI. */

import {
  GUEST_EMAIL_MAX,
  GUEST_NAME_MAX,
  isPhoneNumber,
  parseLocationId,
  parsePartySize,
} from "@/lib/booking";
import type { LocationId } from "@/lib/types";

/** Where guests sign in, sign up, confirm their email and see their account. */
export const GUEST_SIGN_IN_PATH = "/sign-in";
export const GUEST_SIGN_UP_PATH = "/sign-up";
export const VERIFY_EMAIL_PATH = "/verify-email";
export const ACCOUNT_PATH = "/account";
export const ACCOUNT_SETTINGS_PATH = "/account/settings";
export const FORGOT_PASSWORD_PATH = "/forgot-password";
export const RESET_PASSWORD_PATH = "/reset-password";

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

/** Longest phone number a guest's account keeps (the `guests` check). */
export const GUEST_PHONE_MAX = 30;

/**
 * Requests that email someone, per client and window: signing up and
 * asking for a new verification link share this limit, so a script can't
 * flood an inbox.
 */
export const ACCOUNT_EMAILS_PER_WINDOW = 5;
export const ACCOUNT_EMAIL_WINDOW_MINUTES = 60;

/**
 * Password reset requests per client and window, counted apart from
 * {@link ACCOUNT_EMAILS_PER_WINDOW}, so a guest who has used those up
 * signing up can still reset their password.
 */
export const PASSWORD_RESETS_PER_WINDOW = 5;
export const PASSWORD_RESET_WINDOW_MINUTES = 60;

/**
 * The least time a password reset request takes, in milliseconds. For an
 * email with an account, Better Auth also writes the token and queues the
 * email; waiting out the same floor (the one it uses itself for new
 * verification links) keeps the response time from saying which it was.
 */
export const RESET_REQUEST_MIN_MS = 500;

/**
 * Guest sign-in attempts per client and window, right or wrong. Checking
 * the password to change it or to delete the account counts too.
 */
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

export const EMAIL_MISSING_MESSAGE = "Enter your email address.";
export const RESET_LINK_SENT_MESSAGE = `If there's an account with that email, we've emailed a link to reset your password. It works for ${PASSWORD_RESET_LINK_MINUTES} minutes.`;
export const TOO_MANY_PASSWORD_RESETS_MESSAGE =
  "We've sent several reset links from here recently. Please wait an hour and try again.";
export const INVALID_RESET_LINK_MESSAGE =
  "That link has expired or has already been used. Ask for a new one.";

export const NEW_PASSWORD_LENGTH_MESSAGE = `Choose a password of ${GUEST_PASSWORD_MIN} to ${GUEST_PASSWORD_MAX} characters.`;
export const PASSWORDS_DIFFER_MESSAGE = "The two new passwords don't match.";
// One message whatever was wrong with it, as at sign-in.
export const WRONG_PASSWORD_MESSAGE = "That password isn't right.";
export const CURRENT_PASSWORD_MISSING_MESSAGE = "Enter your current password.";
export const DELETE_PASSWORD_MISSING_MESSAGE =
  "Enter your password to delete your account.";
export const TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE =
  "Too many password attempts. Please wait 15 minutes and try again.";
export const PASSWORD_CHANGED_MESSAGE =
  "Your password has been changed, and you've been signed out everywhere else.";
export const PROFILE_SAVED_MESSAGE = "Your details have been saved.";

/** Shown once the guest's preferences are saved. */
export const PREFERENCES_SAVED_MESSAGE = "Preferences saved.";

/**
 * Checks a new password and its confirmation.
 *
 * @returns a message for the guest, or `undefined` when it will do.
 */
export function validateNewPassword(
  password: string,
  confirmation: string,
): string | undefined {
  if (
    password.length < GUEST_PASSWORD_MIN ||
    password.length > GUEST_PASSWORD_MAX
  ) {
    return NEW_PASSWORD_LENGTH_MESSAGE;
  }
  if (password !== confirmation) return PASSWORDS_DIFFER_MESSAGE;
  return undefined;
}

/** What a guest can change about themselves: their email is fixed. */
export type GuestProfile = { name: string; phone: string | null };

/**
 * Checks a guest's name and phone, as typed: the name is required, the
 * phone optional but, when given, a number the booking form would take.
 *
 * @returns the profile trimmed, with no phone as `null`, or the first
 *   problem as a message for the guest.
 */
export function validateGuestProfile(input: {
  name: string;
  phone: string;
}): { profile: GuestProfile; error?: undefined } | { error: string } {
  const name = input.name.trim();
  const phone = input.phone.trim();
  if (!name) return { error: "Enter your name." };
  if (name.length > GUEST_NAME_MAX) {
    return {
      error: `Use ${GUEST_NAME_MAX} characters or fewer for your name.`,
    };
  }
  if (phone && (phone.length > GUEST_PHONE_MAX || !isPhoneNumber(phone))) {
    return {
      error: "Enter a phone number with 7 to 15 digits, or leave it empty.",
    };
  }
  return { profile: { name, phone: phone || null } };
}

/**
 * A guest's choices: reminder emails the day before a booking, and where
 * and for how many the booking form starts (null for its usual start).
 */
export type GuestPreferences = {
  reminderEmails: boolean;
  defaultPartySize: number | null;
  favouriteLocationId: LocationId | null;
};

/**
 * Checks a guest's preferences as the settings form sends them: the
 * reminder box is present only when ticked, and an empty choice means no
 * preference.
 */
export function validateGuestPreferences(input: {
  reminderEmails: string;
  defaultPartySize: string;
  favouriteLocationId: string;
}): { preferences: GuestPreferences; error?: undefined } | { error: string } {
  const defaultPartySize =
    input.defaultPartySize === ""
      ? null
      : parsePartySize(input.defaultPartySize);
  if (input.defaultPartySize !== "" && defaultPartySize === null) {
    return { error: "Choose a party size from the list." };
  }
  const favouriteLocationId =
    input.favouriteLocationId === ""
      ? null
      : parseLocationId(input.favouriteLocationId);
  if (input.favouriteLocationId !== "" && favouriteLocationId === null) {
    return { error: "Choose a location from the list." };
  }
  return {
    preferences: {
      reminderEmails: input.reminderEmails !== "",
      defaultPartySize,
      favouriteLocationId,
    },
  };
}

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
    return { error: NEW_PASSWORD_LENGTH_MESSAGE };
  }
  return { guest: { name, email, password } };
}
