import { OrderError, type OrderErrorCode } from "@/lib/orders";

/**
 * What an order Server Action returns. Expected failures travel as values,
 * because production builds replace thrown error messages with a generic
 * one before they reach the browser.
 */
export type OrderResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: OrderErrorCode; message: string };

/** For a failure that isn't an {@link OrderError}, e.g. a lost connection. */
export const ORDER_REQUEST_FAILED_MESSAGE =
  "Something went wrong. Please try again.";

/**
 * Runs an order operation on the server and turns an {@link OrderError}
 * into a failed result.
 *
 * @throws anything else, e.g. a lost database connection, so it stays a
 *   server error and its details never reach the browser.
 */
export async function toOrderResult<T>(
  run: () => Promise<T>,
): Promise<OrderResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (!(error instanceof OrderError)) throw error;
    return { ok: false, error: error.code, message: error.message };
  }
}
