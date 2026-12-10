"use server";

import { APIError } from "better-auth/api";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  toActionResult,
  type ActionResult,
} from "@/features/booking/action-result";
import { getGuestAuth, requireGuest, type Guest } from "@/lib/accounts";
import {
  ACCOUNT_PATH,
  CHECK_INBOX_MESSAGE,
  EMAIL_NOT_CONFIRMED_MESSAGE,
  EMAIL_NOT_CONFIRMED_NO_RESEND_MESSAGE,
  GUEST_INVALID_CREDENTIALS_MESSAGE,
  GUEST_SIGN_IN_MISSING_MESSAGE,
  INVALID_VERIFICATION_LINK_MESSAGE,
  NEW_LINK_MISSING_MESSAGE,
  NEW_LINK_SENT_MESSAGE,
  TOO_MANY_ACCOUNT_EMAILS_MESSAGE,
  TOO_MANY_GUEST_SIGN_IN_ATTEMPTS_MESSAGE,
  validateNewGuest,
} from "@/lib/accounts/rules";
import {
  TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
  TooManyAttemptsError,
  parseBookingChange,
  parseBookingLookup,
  parseChangeSearch,
} from "@/lib/booking";
import { getClientKey } from "@/lib/client-key";
import {
  getAccountEmailRateLimiter,
  getBookingService,
  getGuestSignInRateLimiter,
  getManageRateLimiter,
} from "@/lib/services";
import type {
  BookingLookup,
  BookingTimelineEvent,
  ManagedBooking,
  TimeSlot,
} from "@/lib/types";

import { field } from "./form-data";

/*
 * Guest account Server Actions, used as form actions so every form works
 * before the page's JavaScript has loaded. None of them says whether an
 * email has an account.
 */

/** What the sign-up form shows after an attempt. */
export type SignUpState = {
  /** `sent` once the guest should check their inbox. */
  status: "idle" | "error" | "sent";
  message: string | null;
  /** As typed, so they don't have to be typed again. */
  name: string;
  email: string;
};

/** What the sign-in form shows after an attempt. */
export type GuestSignInState = { message: string | null; email: string };

/** What the confirm-email form shows after a failed attempt. */
export type VerifyEmailState = { message: string | null };

/** What the new-link form shows after a request. */
export type NewLinkState = {
  status: "idle" | "error" | "sent";
  message: string | null;
  email: string;
};

/** Whether this client may trigger another account email. */
async function mayEmail(): Promise<boolean> {
  return getAccountEmailRateLimiter().consume(await getClientKey());
}

/**
 * Creates a guest account and queues the email confirming it. Answers the
 * same when the email already has an account, which instead gets an email
 * saying so (see lib/accounts/config.ts). Counts towards the client's
 * account email limit.
 */
export async function signUpAction(
  _previous: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const typed = {
    name: field(formData, "name").trim(),
    email: field(formData, "email").trim(),
  };
  const checked = validateNewGuest({
    ...typed,
    password: field(formData, "password"),
  });
  if (checked.error !== undefined) {
    return { status: "error", message: checked.error, ...typed };
  }
  if (!(await mayEmail())) {
    return {
      status: "error",
      message: TOO_MANY_ACCOUNT_EMAILS_MESSAGE,
      ...typed,
    };
  }

  await getGuestAuth().api.signUpEmail({
    body: checked.guest,
    headers: await headers(),
  });
  return { status: "sent", message: CHECK_INBOX_MESSAGE, ...typed };
}

/**
 * Signs a guest in and sends them to their account. Every attempt counts
 * towards the client's sign-in limit, apart from staff's. An unknown email
 * and a wrong password get the same message; the right password on an
 * unconfirmed email gets a new verification link, within the account
 * email limit.
 */
export async function guestSignInAction(
  _previous: GuestSignInState,
  formData: FormData,
): Promise<GuestSignInState> {
  const typed = field(formData, "email").trim();
  const password = field(formData, "password");
  if (!typed || !password) {
    return { message: GUEST_SIGN_IN_MISSING_MESSAGE, email: typed };
  }
  if (!(await getGuestSignInRateLimiter().consume(await getClientKey()))) {
    return { message: TOO_MANY_GUEST_SIGN_IN_ATTEMPTS_MESSAGE, email: typed };
  }

  const email = typed.toLowerCase();
  const auth = getGuestAuth();
  try {
    await auth.api.signInEmail({
      body: { email, password },
      headers: await headers(),
    });
  } catch (error) {
    if (!(error instanceof APIError) || error.statusCode >= 500) throw error;
    if (error.body?.code !== "EMAIL_NOT_VERIFIED") {
      // Wrong password, unknown email, or one Better Auth can't parse.
      return { message: GUEST_INVALID_CREDENTIALS_MESSAGE, email: typed };
    }
    if (!(await mayEmail())) {
      return { message: EMAIL_NOT_CONFIRMED_NO_RESEND_MESSAGE, email: typed };
    }
    await auth.api.sendVerificationEmail({ body: { email } });
    return { message: EMAIL_NOT_CONFIRMED_MESSAGE, email: typed };
  }
  redirect(ACCOUNT_PATH);
}

/**
 * Confirms a guest's email with the token from their link, signs them in
 * and sends them to their account. Posted from a button on
 * `/verify-email`, so a mail scanner that opens the link uses nothing up.
 * Expired, tampered and unknown tokens get one message.
 */
export async function verifyEmailAction(
  _previous: VerifyEmailState,
  formData: FormData,
): Promise<VerifyEmailState> {
  const token = field(formData, "token");
  if (!token) return { message: INVALID_VERIFICATION_LINK_MESSAGE };
  try {
    await getGuestAuth().api.verifyEmail({
      query: { token },
      headers: await headers(),
    });
  } catch (error) {
    if (error instanceof APIError && error.statusCode < 500) {
      return { message: INVALID_VERIFICATION_LINK_MESSAGE };
    }
    throw error;
  }
  // An email already confirmed isn't signed in again; /account then asks
  // the guest to sign in.
  redirect(ACCOUNT_PATH);
}

/**
 * Sends a new verification link, if the email has an account waiting to
 * be confirmed. Answers the same either way, and Better Auth takes as long
 * either way. Counts towards the client's account email limit.
 */
export async function requestNewLinkAction(
  _previous: NewLinkState,
  formData: FormData,
): Promise<NewLinkState> {
  const typed = field(formData, "email").trim();
  if (!typed) {
    return { status: "error", message: NEW_LINK_MISSING_MESSAGE, email: "" };
  }
  if (!(await mayEmail())) {
    return {
      status: "error",
      message: TOO_MANY_ACCOUNT_EMAILS_MESSAGE,
      email: typed,
    };
  }
  try {
    // Without the request's cookies, so a signed-in guest gets the same
    // answer as anyone else.
    await getGuestAuth().api.sendVerificationEmail({
      body: { email: typed.toLowerCase() },
    });
  } catch (error) {
    // Only an address Better Auth can't parse; answer as for any other.
    if (!(error instanceof APIError) || error.statusCode >= 500) throw error;
  }
  return { status: "sent", message: NEW_LINK_SENT_MESSAGE, email: typed };
}

/** Ends this browser's guest session and returns to the home page. */
export async function guestSignOutAction(): Promise<void> {
  await getGuestAuth().api.signOut({ headers: await headers() });
  redirect("/");
}

/*
 * Changing and cancelling from a guest's account. The lookup is the
 * booking's reference and the signed-in guest's verified email, taken
 * from the session and never from the browser, so a guest can only reach
 * bookings made with their own email; anything else gets the manage
 * page's "not found" answer. The booking rules and the manage rate limit
 * apply exactly as on /manage-booking.
 */

/**
 * Builds the signed-in guest's lookup for a booking, counts the attempt
 * under the manage limit, then calls `run`. Call `requireGuest()` first,
 * outside `toActionResult`, so a signed-out guest is redirected before
 * anything else happens.
 *
 * @throws {TooManyAttemptsError} once the client is over the manage limit.
 */
async function withOwnBooking<T>(
  guest: Guest,
  reference: unknown,
  run: (lookup: BookingLookup) => Promise<T>,
): Promise<T> {
  const lookup = parseBookingLookup({ reference, email: guest.email });
  if (!(await getManageRateLimiter().consume(await getClientKey()))) {
    throw new TooManyAttemptsError(TOO_MANY_MANAGE_ATTEMPTS_MESSAGE);
  }
  return run(lookup);
}

/**
 * Open times for moving one of the guest's bookings.
 *
 * @param reference - untrusted; the booking's reference.
 * @param search - untrusted; should have a `date` and a `partySize`.
 */
export async function findTimesForAccountChangeAction(
  reference: unknown,
  search: unknown,
): Promise<ActionResult<TimeSlot[]>> {
  const guest = await requireGuest();
  return toActionResult(() => {
    const parsed = parseChangeSearch(search);
    return withOwnBooking(guest, reference, (lookup) =>
      getBookingService().getTimesForChange(lookup, parsed),
    );
  });
}

/**
 * Moves one of the guest's bookings to a new date, time or party size.
 *
 * @param reference - untrusted; the booking's reference.
 * @param change - untrusted; should be a `BookingChange`.
 */
export async function changeAccountBookingAction(
  reference: unknown,
  change: unknown,
): Promise<ActionResult<ManagedBooking>> {
  const guest = await requireGuest();
  return toActionResult(async () => {
    const parsed = parseBookingChange(change);
    const changed = await withOwnBooking(guest, reference, (lookup) =>
      getBookingService().changeBooking(lookup, parsed),
    );
    // The account's counts come from the server: read them again.
    refresh();
    return changed;
  });
}

/**
 * Cancels one of the guest's bookings.
 *
 * @param reference - untrusted; the booking's reference.
 */
export async function cancelAccountBookingAction(
  reference: unknown,
): Promise<ActionResult<ManagedBooking>> {
  const guest = await requireGuest();
  return toActionResult(async () => {
    const cancelled = await withOwnBooking(guest, reference, (lookup) =>
      getBookingService().cancelBooking(lookup),
    );
    // The account's counts come from the server: read them again.
    refresh();
    return cancelled;
  });
}

/**
 * The history of one of the guest's bookings, oldest first.
 *
 * @param reference - untrusted; the booking's reference.
 */
export async function getAccountBookingHistoryAction(
  reference: unknown,
): Promise<ActionResult<BookingTimelineEvent[]>> {
  const guest = await requireGuest();
  return toActionResult(() =>
    withOwnBooking(guest, reference, (lookup) =>
      getBookingService().getBookingTimeline(lookup),
    ),
  );
}
