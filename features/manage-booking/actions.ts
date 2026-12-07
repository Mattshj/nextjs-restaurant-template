"use server";

import {
  toActionResult,
  type ActionResult,
} from "@/features/booking/action-result";
import {
  getAvailabilityService,
  getManageRateLimiter,
} from "@/lib/availability";
import {
  TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
  TooManyAttemptsError,
  parseBookingChange,
  parseBookingLookup,
  parseChangeSearch,
} from "@/lib/booking";
import { getClientKey } from "@/lib/client-key";
import type { BookingLookup, ManagedBooking, TimeSlot } from "@/lib/types";

/*
 * Server Actions behind the manage-booking page. There is no sign-in, so
 * every call proves ownership again with the reference and email, and
 * every call counts towards a per-client limit, so references can't be
 * guessed. Arguments are `unknown` and parsed here, as in the booking
 * actions.
 */

/**
 * Parses the lookup, counts the attempt for this client, then calls `run`.
 *
 * @throws {TooManyAttemptsError} once the client is over the manage limit.
 */
async function withLookup<T>(
  input: unknown,
  run: (lookup: BookingLookup) => Promise<T>,
): Promise<T> {
  const lookup = parseBookingLookup(input);
  if (!(await getManageRateLimiter().consume(await getClientKey()))) {
    throw new TooManyAttemptsError(TOO_MANY_MANAGE_ATTEMPTS_MESSAGE);
  }
  return run(lookup);
}

/**
 * Finds a booking by reference and email.
 *
 * @param lookup - untrusted; should be a `BookingLookup`.
 * @returns the booking, or `booking-not-found` if reference and email
 *   don't both match.
 */
export async function findBookingAction(
  lookup: unknown,
): Promise<ActionResult<ManagedBooking>> {
  return toActionResult(() =>
    withLookup(lookup, (verified) =>
      getAvailabilityService().findBooking(verified),
    ),
  );
}

/**
 * Open times for moving a booking to another date or party size.
 *
 * @param lookup - untrusted; should be a `BookingLookup`.
 * @param search - untrusted; should have a `date` and a `partySize`.
 */
export async function findTimesForChangeAction(
  lookup: unknown,
  search: unknown,
): Promise<ActionResult<TimeSlot[]>> {
  return toActionResult(() => {
    const parsed = parseChangeSearch(search);
    return withLookup(lookup, (verified) =>
      getAvailabilityService().getTimesForChange(verified, parsed),
    );
  });
}

/**
 * Moves a booking to a new date, time or party size.
 *
 * @param lookup - untrusted; should be a `BookingLookup`.
 * @param change - untrusted; should be a `BookingChange`.
 * @returns the moved booking, or `slot-unavailable` if the time was taken
 *   meanwhile.
 */
export async function changeBookingAction(
  lookup: unknown,
  change: unknown,
): Promise<ActionResult<ManagedBooking>> {
  return toActionResult(() => {
    const parsed = parseBookingChange(change);
    return withLookup(lookup, (verified) =>
      getAvailabilityService().changeBooking(verified, parsed),
    );
  });
}

/**
 * Cancels a booking.
 *
 * @param lookup - untrusted; should be a `BookingLookup`.
 */
export async function cancelBookingAction(
  lookup: unknown,
): Promise<ActionResult<ManagedBooking>> {
  return toActionResult(() =>
    withLookup(lookup, (verified) =>
      getAvailabilityService().cancelBooking(verified),
    ),
  );
}
