"use server";

import {
  toOrderResult,
  type OrderResult,
} from "@/features/order/action-result";
import { TOO_MANY_MANAGE_ATTEMPTS_MESSAGE } from "@/lib/booking";
import { getClientKey } from "@/lib/client-key";
import { OrderError, parseOrderLookup } from "@/lib/orders";
import { getManageRateLimiter, getOrderService } from "@/lib/services";
import type { ManagedOrder, OrderLookup } from "@/lib/types";

/*
 * Server Actions behind the manage-order page. As for bookings, there is no
 * sign-in: each call proves whose order it is again with the reference and
 * email, and counts towards the same per-client limit, so references can't
 * be guessed. Arguments are `unknown` and parsed here.
 */

/** Parses the lookup, counts the attempt for this client, then calls `run`. */
function withLookup<T>(
  input: unknown,
  run: (lookup: OrderLookup) => Promise<T>,
): Promise<OrderResult<T>> {
  return toOrderResult(async () => {
    const lookup = parseOrderLookup(input);
    if (!(await getManageRateLimiter().consume(await getClientKey()))) {
      throw new OrderError(
        "too-many-attempts",
        TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
      );
    }
    return run(lookup);
  });
}

/**
 * Finds a pickup order by reference and email.
 *
 * @param lookup - untrusted; should be an `OrderLookup`.
 * @returns the order, or `order-not-found` if reference and email don't
 *   both match.
 */
export async function findOrderAction(
  lookup: unknown,
): Promise<OrderResult<ManagedOrder>> {
  return withLookup(lookup, (verified) =>
    getOrderService().findOrder(verified),
  );
}

/**
 * Cancels a pickup order.
 *
 * @param lookup - untrusted; should be an `OrderLookup`.
 * @returns the cancelled order, or `order-closed` once it's too late.
 */
export async function cancelOrderAction(
  lookup: unknown,
): Promise<OrderResult<ManagedOrder>> {
  return withLookup(lookup, (verified) =>
    getOrderService().cancelOrder(verified),
  );
}
