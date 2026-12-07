import {
  BookingClosedError,
  BookingNotFoundError,
  BookingRequestError,
  HoldExpiredError,
  HoldLimitError,
  SlotUnavailableError,
  TooManyAttemptsError,
} from "@/lib/booking";

/** Error codes a failed booking action can return, one per error class. */
const errorClasses = {
  "invalid-request": BookingRequestError,
  "slot-unavailable": SlotUnavailableError,
  "hold-limit": HoldLimitError,
  "hold-expired": HoldExpiredError,
  "booking-not-found": BookingNotFoundError,
  "booking-closed": BookingClosedError,
  "too-many-attempts": TooManyAttemptsError,
} as const;

type ActionError = keyof typeof errorClasses;

/**
 * What a booking Server Action returns. Expected failures travel as values
 * because production builds replace thrown error messages with a generic
 * one before they reach the browser.
 */
export type ActionResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: ActionError;
      message: string;
    };

/**
 * Runs a booking operation on the server and turns the booking errors the
 * guest should see into a failed result.
 *
 * @throws anything else, e.g. a lost database connection, so it stays a
 *   server error and its details never reach the browser.
 */
export async function toActionResult<T>(
  run: () => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    for (const [code, ErrorClass] of Object.entries(errorClasses)) {
      if (error instanceof ErrorClass) {
        return {
          ok: false,
          error: code as ActionError,
          message: error.message,
        };
      }
    }
    throw error;
  }
}

/**
 * The browser-side inverse of {@link toActionResult}: returns the value, or
 * rethrows the original error class so callers handle it as before.
 *
 * @throws the error class matching the result's code, e.g.
 *   `SlotUnavailableError` for `slot-unavailable`.
 */
export function unwrapActionResult<T>(result: ActionResult<T>): T {
  if (result.ok) return result.value;
  throw new errorClasses[result.error](result.message);
}
