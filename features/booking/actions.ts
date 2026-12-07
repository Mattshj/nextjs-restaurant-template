"use server";

import { getAvailabilityService, getHoldRateLimiter } from "@/lib/availability";
import {
  HoldLimitError,
  TOO_MANY_HOLD_ATTEMPTS_MESSAGE,
  parseAvailabilityRequest,
  parseHoldRequest,
} from "@/lib/booking";
import { getClientKey } from "@/lib/client-key";
import type { TableHold, TimeSlot } from "@/lib/types";

import { toActionResult, type ActionResult } from "./action-result";

/*
 * Server Actions behind the booking form. Anyone can POST to them directly,
 * so every argument is `unknown` and is parsed here; the service then checks
 * the booking rules (party size, dates, opening times) against the database.
 */

/**
 * Open start times for a search.
 *
 * @param input - untrusted; should be an `AvailabilityRequest`.
 */
export async function findTablesAction(
  input: unknown,
): Promise<ActionResult<TimeSlot[]>> {
  return toActionResult(() =>
    getAvailabilityService().getAvailability(parseAvailabilityRequest(input)),
  );
}

/**
 * Holds a table for the chosen time. Guests don't sign in, so limits apply
 * per client (see lib/client-key.ts): a cap on attempts per window here,
 * and a cap on live holds in the service.
 *
 * @param input - untrusted; should be a `HoldRequest`.
 * @returns the hold; `slot-unavailable` if the time was taken meanwhile;
 *   or `hold-limit` if this client is over either limit.
 */
export async function holdTableAction(
  input: unknown,
): Promise<ActionResult<TableHold>> {
  return toActionResult(async () => {
    // Parse first: malformed input is rejected without touching the database.
    const request = parseHoldRequest(input);
    const client = { key: await getClientKey() };
    if (!(await getHoldRateLimiter().consume(client.key))) {
      throw new HoldLimitError(TOO_MANY_HOLD_ATTEMPTS_MESSAGE);
    }
    return getAvailabilityService().holdTable(request, client);
  });
}

/**
 * Gives a held table back. Anything but a hold id is ignored. Hold ids are
 * random UUIDs, so only the guest who received one can release it.
 *
 * @param holdId - untrusted; should be a `TableHold` id.
 */
export async function releaseHoldAction(holdId: unknown): Promise<void> {
  if (typeof holdId !== "string") return;
  await getAvailabilityService().releaseHold(holdId);
}
