import { unwrapActionResult } from "@/features/booking/action-result";
import type { BookingChangeService } from "@/lib/types";

import {
  cancelAccountBookingAction,
  changeAccountBookingAction,
  findTimesForAccountChangeAction,
} from "./actions";

/**
 * Changing and cancelling from the account page, in the browser: the same
 * interface as the manage-booking page's, so its forms are reused. Only the
 * reference is sent; the server uses the signed-in guest's email.
 */
export const accountChangeService: BookingChangeService = {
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
};
