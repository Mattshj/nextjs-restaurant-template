"use server";

import { getCurrentGuest } from "@/lib/accounts";
import { getBookingService, getHoldRateLimiter } from "@/lib/services";
import {
  BookingRequestError,
  HoldLimitError,
  TOO_MANY_HOLD_ATTEMPTS_MESSAGE,
  parseAvailabilityRequest,
  parseGuestDetails,
  parseHoldRequest,
} from "@/lib/booking";
import { getClientKey } from "@/lib/client-key";
import type {
  BookingDefaults,
  ConfirmedBooking,
  SavedGuestDetails,
  TableHold,
  TimeSlot,
} from "@/lib/types";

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
    getBookingService().getAvailability(parseAvailabilityRequest(input)),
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
    return getBookingService().holdTable(request, client);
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
  await getBookingService().releaseHold(holdId);
}

/**
 * Confirms the guest's held table with their details. Holding the hold id
 * is the permission to confirm it, as with releasing: ids are random UUIDs
 * that only the guest who placed the hold received.
 *
 * @param holdId - untrusted; should be a `TableHold` id.
 * @param details - untrusted; should be `GuestDetails`.
 * @returns the booking; `invalid-request` for invalid details; or
 *   `hold-expired` if the hold is no longer live.
 */
export async function confirmBookingAction(
  holdId: unknown,
  details: unknown,
): Promise<ActionResult<ConfirmedBooking>> {
  return toActionResult(async () => {
    const guest = parseGuestDetails(details);
    if (typeof holdId !== "string") {
      throw new BookingRequestError("Invalid booking request.");
    }
    return getBookingService().confirmBooking(holdId, guest);
  });
}

/**
 * The signed-in guest's name, email and phone, to fill in the booking
 * form's details step; `null` for anyone not signed in with a confirmed
 * email. Only ever the session's own guest: it takes no arguments.
 */
export async function getSavedGuestDetailsAction(): Promise<SavedGuestDetails | null> {
  const guest = await getCurrentGuest();
  if (!guest?.emailVerified) return null;
  return { name: guest.name, email: guest.email, phone: guest.phone ?? "" };
}

/**
 * Where and for how many a signed-in guest's booking form starts, from
 * their preferences; `null` for anyone else. Takes no arguments: only
 * ever the session's own guest.
 */
export async function getBookingDefaultsAction(): Promise<BookingDefaults | null> {
  const guest = await getCurrentGuest();
  if (!guest?.emailVerified) return null;
  return {
    partySize: guest.preferences.defaultPartySize,
    locationId: guest.preferences.favouriteLocationId,
  };
}
