/** Staff sign-in rules and messages, shared by the server and the UI. */

/** Where staff sign in. `/sign-in` is for guests. */
export const STAFF_SIGN_IN_PATH = "/staff/sign-in";

/** Staff stay signed in for one long service, then sign in again. */
export const STAFF_SESSION_HOURS = 12;

/** Passwords are set by a manager with `pnpm staff:create`. */
export const STAFF_PASSWORD_MIN = 12;
export const STAFF_PASSWORD_MAX = 128;

/**
 * Sign-in attempts one client may make per window, right or wrong, so
 * passwords can't be guessed at speed.
 */
export const SIGN_IN_ATTEMPTS_PER_WINDOW = 10;
export const SIGN_IN_ATTEMPT_WINDOW_MINUTES = 15;

// One message for an unknown email and a wrong password, so the form
// doesn't reveal who has an account.
export const INVALID_CREDENTIALS_MESSAGE =
  "That email and password don't match a staff account.";
export const SIGN_IN_MISSING_MESSAGE = "Enter your email and password.";
export const TOO_MANY_SIGN_IN_ATTEMPTS_MESSAGE =
  "Too many sign-in attempts. Please wait 15 minutes and try again.";

/** Where managers see covers, no-shows and busy times. */
export const INSIGHTS_PATH = "/host/insights";

export const MANAGERS_ONLY_MESSAGE = "Insights are for managers only.";

/**
 * A signed-in member of staff asked for something only managers may see.
 * Pages check the role first and show a "Managers only" page; this is the
 * data layer's own check, for whoever calls it.
 */
export class ManagersOnlyError extends Error {
  override name = "ManagersOnlyError";
}
