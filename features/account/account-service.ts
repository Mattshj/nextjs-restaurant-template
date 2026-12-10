import { unwrapActionResult } from "@/features/booking/action-result";
import type { AccountBookingService } from "@/lib/types";

import {
  cancelAccountBookingAction,
  changeAccountBookingAction,
  findTimesForAccountChangeAction,
  getAccountBookingHistoryAction,
} from "./actions";

/**
 * The account page's bookings, in the browser: changing and cancelling
 * through the same interface as the manage-booking page's, so its forms are
 * reused, and each booking's history. Only the reference is sent; the
 * server uses the signed-in guest's email.
 */
export const accountBookingService: AccountBookingService = {
  async getTimesForChange(lookup, search) {
    return unwrapActionResult(
      await findTimesForAccountChangeAction(lookup.reference, search),
    );
  },
  async changeBooking(lookup, change) {
    return unwrapActionResult(
      await changeAccountBookingAction(lookup.reference, change),
    );
  },
  async cancelBooking(lookup) {
    return unwrapActionResult(
      await cancelAccountBookingAction(lookup.reference),
    );
  },
  async getBookingTimeline(lookup) {
    return unwrapActionResult(
      await getAccountBookingHistoryAction(lookup.reference),
    );
  },
};
