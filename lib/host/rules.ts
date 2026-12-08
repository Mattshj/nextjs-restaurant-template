/** Rules and messages for what hosts do during service. */

/** How a host can mark a booking; `null` undoes a mark. */
export type ArrivalMark = "seated" | "no_show" | null;

/** A walk-in needs at least this long at a table before midnight. */
export const WALK_IN_MIN_MINUTES = 30;

/** Name shown for a walk-in when the host doesn't ask for one. */
export const WALK_IN_DEFAULT_NAME = "Walk-in";

/** Thrown when a host's action can't be done; the message says why. */
export class HostActionError extends Error {
  override name = "HostActionError";
}

export const BOOKING_CHANGED_MESSAGE =
  "That booking has just changed. The sheet now shows the latest.";
export const NOT_TODAY_MESSAGE = "Only today's bookings can be marked.";
export const NOT_DUE_MESSAGE =
  "A guest can only be a no-show once their booking time has passed.";
export const TABLE_GIVEN_AWAY_MESSAGE =
  "Their table has been given to someone else, so this can't be undone. Seat them as a walk-in instead.";
export const TOO_LATE_FOR_WALK_IN_MESSAGE =
  "It's too late in the day to seat a walk-in.";

export function noTableMessage(partySize: number) {
  return `No table for ${partySize} is free right now.`;
}
