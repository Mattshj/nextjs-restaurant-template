import type { AvailabilityService } from "@/lib/types";

import { unwrapActionResult } from "./action-result";
import {
  confirmBookingAction,
  findTablesAction,
  holdTableAction,
  releaseHoldAction,
} from "./actions";

/**
 * The booking form's availability service in the browser. Each call is a
 * Server Action round trip to whichever service `lib/availability.ts` picks.
 * Failed results are rethrown as their original error classes (see
 * `unwrapActionResult`), so the form handles them as if the service ran here.
 */
export const actionAvailabilityService: AvailabilityService = {
  async getAvailability(request) {
    return unwrapActionResult(await findTablesAction(request));
  },
  async holdTable(request) {
    return unwrapActionResult(await holdTableAction(request));
  },
  releaseHold(holdId) {
    return releaseHoldAction(holdId);
  },
  async confirmBooking(holdId, details) {
    return unwrapActionResult(await confirmBookingAction(holdId, details));
  },
};
