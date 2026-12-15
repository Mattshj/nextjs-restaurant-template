"use server";

import { parseLocationId } from "@/lib/booking";
import { getClientKey } from "@/lib/client-key";
import {
  INVALID_ORDER_MESSAGE,
  OrderError,
  TOO_MANY_ORDER_ATTEMPTS_MESSAGE,
  parseOrderRequest,
} from "@/lib/orders";
import { getOrderRateLimiter, getOrderService } from "@/lib/services";
import type { PickupOptions, PlacedOrder } from "@/lib/types";

import { toOrderResult, type OrderResult } from "./action-result";

/*
 * Server Actions behind the order page. Anyone can POST to them directly,
 * so every argument is `unknown` and is parsed here; the service then
 * checks the pickup time against the database.
 */

/**
 * The days and times a location can still take orders for.
 *
 * @param location - untrusted; should be a `LocationId`.
 */
export async function getPickupOptionsAction(
  location: unknown,
): Promise<OrderResult<PickupOptions>> {
  return toOrderResult(async () => {
    const locationId = parseLocationId(location);
    if (!locationId) {
      throw new OrderError("invalid-request", INVALID_ORDER_MESSAGE);
    }
    return getOrderService().getPickupOptions(locationId);
  });
}

/**
 * Places a pickup order. Guests don't sign in, so attempts are limited per
 * client (see lib/client-key.ts).
 *
 * @param input - untrusted; should have a location, date, time, dishes
 *   (`id` and `quantity`) and the guest's details.
 * @returns the order; `invalid-request`, saying what's wrong;
 *   `time-unavailable` if the pickup time has filled up; or
 *   `too-many-attempts`.
 */
export async function placeOrderAction(
  input: unknown,
): Promise<OrderResult<PlacedOrder>> {
  return toOrderResult(async () => {
    // Parse first: malformed input is rejected without touching the database.
    const request = parseOrderRequest(input);
    if (!(await getOrderRateLimiter().consume(await getClientKey()))) {
      throw new OrderError(
        "too-many-attempts",
        TOO_MANY_ORDER_ATTEMPTS_MESSAGE,
      );
    }
    return getOrderService().placeOrder(request);
  });
}
