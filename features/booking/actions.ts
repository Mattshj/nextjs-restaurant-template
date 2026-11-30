"use server";

import { getAvailabilityService } from "@/lib/availability";
import { parseAvailabilityRequest, parseHoldRequest } from "@/lib/booking";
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
 * Holds a table for the chosen time.
 *
 * @param input - untrusted; should be a `HoldRequest`.
 * @returns the hold, or `slot-unavailable` if the time was taken meanwhile.
 */
export async function holdTableAction(
  input: unknown,
): Promise<ActionResult<TableHold>> {
  return toActionResult(() =>
    getAvailabilityService().holdTable(parseHoldRequest(input)),
  );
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
