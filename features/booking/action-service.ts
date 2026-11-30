import type { AvailabilityService } from "@/lib/types";

import { unwrapActionResult } from "./action-result";
import {
  findTablesAction,
  holdTableAction,
  releaseHoldAction,
} from "./actions";

/**
 * The booking form's availability service in the browser. Each call is a
 * Server Action round trip to whichever service `lib/availability.ts` picks.
 * Failed results are rethrown as `BookingRequestError` or
 * `SlotUnavailableError`, so the form handles them exactly as before.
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
};
