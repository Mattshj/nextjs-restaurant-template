import { unwrapActionResult } from "@/features/booking/action-result";
import type { ManageBookingService } from "@/lib/types";

import {
  cancelBookingAction,
  changeBookingAction,
  findBookingAction,
  findTimesForChangeAction,
} from "./actions";

/**
 * The manage-booking page's service in the browser: each call is a Server
 * Action round trip, and failed results are rethrown as their original
 * error classes.
 */
export const actionManageService: ManageBookingService = {
  async findBooking(lookup) {
    return unwrapActionResult(await findBookingAction(lookup));
  },
  async getTimesForChange(lookup, search) {
    return unwrapActionResult(await findTimesForChangeAction(lookup, search));
  },
  async changeBooking(lookup, change) {
    return unwrapActionResult(await changeBookingAction(lookup, change));
  },
  async cancelBooking(lookup) {
    return unwrapActionResult(await cancelBookingAction(lookup));
  },
};
