import { getDay } from "date-fns";

import {
  HOLD_EXPIRED_MESSAGE,
  HOLD_MINUTES,
  HoldExpiredError,
  HoldLimitError,
  MAX_LIVE_HOLDS_PER_CLIENT,
  SAME_DAY_LEAD_MINUTES,
  SERVICE_TIMES,
  SlotUnavailableError,
  TOO_MANY_LIVE_HOLDS_MESSAGE,
  assertValidHoldRequest,
  assertValidRequest,
  generateReference,
  minutesOfDay,
  parseIsoDate,
  toIsoDate,
} from "@/lib/booking";
import type {
  AvailabilityRequest,
  AvailabilityService,
  ConfirmedBooking,
  GuestDetails,
  HoldClient,
  HoldRequest,
  TableHold,
  TimeSlot,
} from "@/lib/types";

type MockAvailabilityOptions = {
  /** Clock for "today" and same-day cut-offs. Defaults to the real time. */
  now?: () => Date;
  /** Simulated network latency, so loading states are visible. Use 0 in tests. */
  delayMs?: number;
};

/**
 * In-memory stand-in for the booking API. Results are deterministic: the
 * same location, date and party size always return the same times, so
 * demos and tests are repeatable.
 *
 * Mock rules (not real business rules):
 * - Each request has a few slots already taken, chosen from a hash of the
 *   request. Larger parties lose more slots, as big tables sell out first.
 * - Same-day slots need {@link SAME_DAY_LEAD_MINUTES} minutes' notice.
 * - Old Town is closed on Mondays, so the fully booked state can be demoed.
 * - Each slot has one table. While a hold on it is active (not released and
 *   not expired), holding the same slot again fails, as it would for a
 *   second guest. Availability doesn't hide held slots; the clash is
 *   reported when holding, like a real race between two guests.
 * - Confirming a live hold makes it a booking whose slot stays taken.
 * - A client can have at most {@link MAX_LIVE_HOLDS_PER_CLIENT} live
 *   holds, as with the database service.
 *
 * Dates and times use the machine's own timezone; the database service
 * uses each location's.
 */
export function createMockAvailabilityService({
  now = () => new Date(),
  delayMs = 300,
}: MockAvailabilityOptions = {}): AvailabilityService {
  const activeHolds = new Map<string, TableHold>();
  /** Client key of each active hold made for a client, by hold id. */
  const holders = new Map<string, string>();
  /** Confirmed bookings, by id; their slots stay taken. */
  const confirmed = new Map<string, ConfirmedBooking>();
  let holdCount = 0;

  async function getAvailability(
    request: AvailabilityRequest,
  ): Promise<TimeSlot[]> {
    await wait(delayMs);
    const current = now();
    assertValidRequest(request, toIsoDate(current));
    return openTimes(request, current).map((time) => ({ time }));
  }

  async function holdTable(
    request: HoldRequest,
    client?: HoldClient,
  ): Promise<TableHold> {
    await wait(delayMs);
    const current = now();
    assertValidHoldRequest(request, toIsoDate(current));
    dropExpiredHolds(current);
    if (client && liveHoldsOf(client) >= MAX_LIVE_HOLDS_PER_CLIENT) {
      throw new HoldLimitError(TOO_MANY_LIVE_HOLDS_MESSAGE);
    }
    if (
      !openTimes(request, current).includes(request.time) ||
      isHeld(request)
    ) {
      throw new SlotUnavailableError("That time is no longer available.");
    }

    const hold: TableHold = {
      id: `hold-${++holdCount}`,
      request,
      expiresAt: new Date(current.getTime() + HOLD_MINUTES * 60_000),
    };
    activeHolds.set(hold.id, hold);
    if (client) holders.set(hold.id, client.key);
    return hold;
  }

  async function releaseHold(holdId: string): Promise<void> {
    await wait(delayMs);
    activeHolds.delete(holdId);
    holders.delete(holdId);
  }

  function dropExpiredHolds(current: Date) {
    for (const [id, hold] of activeHolds) {
      if (hold.expiresAt <= current) {
        activeHolds.delete(id);
        holders.delete(id);
      }
    }
  }

  function isHeld(request: HoldRequest) {
    return [...activeHolds.values(), ...confirmed.values()].some((booking) =>
      isSameSlot(booking.request, request),
    );
  }

  function liveHoldsOf(client: HoldClient) {
    return [...holders.values()].filter((key) => key === client.key).length;
  }

  async function confirmBooking(
    holdId: string,
    details: GuestDetails,
  ): Promise<ConfirmedBooking> {
    await wait(delayMs);
    dropExpiredHolds(now());
    const hold = activeHolds.get(holdId);
    if (!hold) throw new HoldExpiredError(HOLD_EXPIRED_MESSAGE);

    activeHolds.delete(holdId);
    holders.delete(holdId);
    const booking: ConfirmedBooking = {
      id: hold.id,
      reference: generateReference(),
      request: hold.request,
      guestName: details.name,
    };
    confirmed.set(booking.id, booking);
    return booking;
  }

  return { getAvailability, holdTable, releaseHold, confirmBooking };
}

function isSameSlot(a: HoldRequest, b: HoldRequest) {
  return (
    a.locationId === b.locationId && a.date === b.date && a.time === b.time
  );
}

function openTimes(request: AvailabilityRequest, now: Date): string[] {
  const date = parseIsoDate(request.date);
  if (request.locationId === "old-town" && date && getDay(date) === 1) {
    return [];
  }

  const takenCount =
    request.partySize >= 7 ? 4 : request.partySize >= 5 ? 2 : 1;
  const taken = pickIndexes(
    hash(`${request.locationId}|${request.date}|${request.partySize}`),
    takenCount,
    SERVICE_TIMES.length,
  );

  const isToday = request.date === toIsoDate(now);
  const earliest = isToday
    ? now.getHours() * 60 + now.getMinutes() + SAME_DAY_LEAD_MINUTES
    : 0;

  return SERVICE_TIMES.filter(
    (time, index) => !taken.has(index) && minutesOfDay(time) >= earliest,
  );
}

/** FNV-1a: a small, stable string hash used as a seed. */
function hash(value: string): number {
  let result = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    result = Math.imul(result ^ value.charCodeAt(i), 0x01000193);
  }
  return result >>> 0;
}

/** Picks `count` distinct indexes below `length` from a seeded generator. */
function pickIndexes(seed: number, count: number, length: number) {
  const picked = new Set<number>();
  let state = seed;
  while (picked.size < count) {
    // Linear congruential generator (Numerical Recipes constants).
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    picked.add(state % length);
  }
  return picked;
}

function wait(ms: number) {
  return ms > 0
    ? new Promise<void>((resolve) => setTimeout(resolve, ms))
    : Promise.resolve();
}
