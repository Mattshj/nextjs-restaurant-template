import { BookingRequestError, SlotUnavailableError } from "@/lib/booking";

/**
 * What a booking Server Action returns. Expected failures travel as values
 * because production builds replace thrown error messages with a generic
 * one before they reach the browser.
 */
export type ActionResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: "invalid-request" | "slot-unavailable";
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
    if (error instanceof BookingRequestError) {
      return { ok: false, error: "invalid-request", message: error.message };
    }
    if (error instanceof SlotUnavailableError) {
      return { ok: false, error: "slot-unavailable", message: error.message };
    }
    throw error;
  }
}

/**
 * The browser-side inverse of {@link toActionResult}: returns the value, or
 * rethrows the original error class so callers handle it as before.
 *
 * @throws {BookingRequestError | SlotUnavailableError} for a failed result.
 */
export function unwrapActionResult<T>(result: ActionResult<T>): T {
  if (result.ok) return result.value;
  throw result.error === "slot-unavailable"
    ? new SlotUnavailableError(result.message)
    : new BookingRequestError(result.message);
}
