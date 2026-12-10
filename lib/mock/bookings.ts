import { getDay } from "date-fns";

import {
  BOOKING_CANCELLED_MESSAGE,
  BOOKING_NOT_FOUND_MESSAGE,
  BOOKING_STARTED_MESSAGE,
  BookingClosedError,
  BookingNotFoundError,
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
  minutesToTime,
  orderAccountBookings,
  parseIsoDate,
  toIsoDate,
} from "@/lib/booking";
import type {
  AvailabilityRequest,
  BookingSeating,
  BookingService,
  BookingChange,
  BookingLookup,
  BookingSlot,
  BookingTimelineEvent,
  ConfirmedBooking,
  GuestDetails,
  GuestStats,
  HoldClient,
  HoldRequest,
  LocationId,
  ManagedBooking,
  TableHold,
  TimeSlot,
} from "@/lib/types";

/** A confirmed or cancelled booking, as the mock keeps it. */
type MockBooking = ConfirmedBooking & {
  email: string;
  status: "confirmed" | "cancelled";
};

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
 * - Confirming a live hold makes it a booking whose slot stays taken
 *   until it is cancelled. Bookings can be found by reference and email
 *   (any case), then moved to another open slot or cancelled until they
 *   start.
 * - A client can have at most {@link MAX_LIVE_HOLDS_PER_CLIENT} live
 *   holds, as with the database service.
 * - Confirming, changing and cancelling are recorded in each booking's
 *   history, as the database service records them. The mock has no
 *   hosts, so nothing is ever marked by the restaurant.
 *
 * Dates and times use the machine's own timezone; the database service
 * uses each location's.
 */
/** A seating's length, as the database's default per location. */
const MOCK_SEATING_MINUTES = 120;

/** When a mock booking's seating ends, in the machine's timezone. */
function mockSeating(request: HoldRequest): BookingSeating {
  return {
    endTime: minutesToTime(minutesOfDay(request.time) + MOCK_SEATING_MINUTES),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function createMockBookingService({
  now = () => new Date(),
  delayMs = 300,
}: MockAvailabilityOptions = {}): BookingService {
  const activeHolds = new Map<string, TableHold>();
  /** Client key of each active hold made for a client, by hold id. */
  const holders = new Map<string, string>();
  /** Confirmed and cancelled bookings, by id. Confirmed ones keep their slot. */
  const confirmed = new Map<string, MockBooking>();
  /** Each booking's history, oldest first, by booking id. */
  const histories = new Map<string, BookingTimelineEvent[]>();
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

  /** Whether a hold or another confirmed booking has the slot. */
  function isHeld(request: HoldRequest, ignoreId?: string) {
    const bookings = [...confirmed.values()].filter(
      (booking) => booking.status === "confirmed" && booking.id !== ignoreId,
    );
    return [...activeHolds.values(), ...bookings].some((booking) =>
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
      seating: mockSeating(hold.request),
    };
    confirmed.set(booking.id, {
      ...booking,
      email: details.email,
      status: "confirmed",
    });
    record(booking.id, { kind: "confirmed" });
    return booking;
  }

  /** @throws {BookingNotFoundError} unless reference and email both match. */
  function findOwned(lookup: BookingLookup): MockBooking {
    const booking = [...confirmed.values()].find(
      (candidate) =>
        candidate.reference === lookup.reference &&
        candidate.email.toLowerCase() === lookup.email.toLowerCase(),
    );
    if (!booking) throw new BookingNotFoundError(BOOKING_NOT_FOUND_MESSAGE);
    return booking;
  }

  function toManaged(booking: MockBooking): ManagedBooking {
    const current = now();
    const today = toIsoDate(current);
    const minutes = current.getHours() * 60 + current.getMinutes();
    const { date, time } = booking.request;
    const started =
      date < today || (date === today && minutesOfDay(time) <= minutes);
    return {
      reference: booking.reference,
      status: booking.status,
      request: booking.request,
      guestName: booking.guestName,
      canChange: booking.status === "confirmed" && !started,
      seating: mockSeating(booking.request),
    };
  }

  /** @throws {BookingClosedError} if the booking is cancelled or has started. */
  function findChangeable(lookup: BookingLookup): MockBooking {
    const booking = findOwned(lookup);
    if (!toManaged(booking).canChange) {
      throw new BookingClosedError(
        booking.status === "cancelled"
          ? BOOKING_CANCELLED_MESSAGE
          : BOOKING_STARTED_MESSAGE,
      );
    }
    return booking;
  }

  async function findBooking(lookup: BookingLookup): Promise<ManagedBooking> {
    await wait(delayMs);
    return toManaged(findOwned(lookup));
  }

  async function listBookingsForEmail(
    email: string,
  ): Promise<ManagedBooking[]> {
    await wait(delayMs);
    const owned = [...confirmed.values()].filter(
      (booking) => booking.email.toLowerCase() === email.toLowerCase(),
    );
    return orderAccountBookings(owned.map(toManaged));
  }

  /** As the database service counts them. No host ever seats a mock guest. */
  async function getGuestStats(email: string): Promise<GuestStats> {
    await wait(delayMs);
    const owned = [...confirmed.values()].filter(
      (booking) => booking.email.toLowerCase() === email.toLowerCase(),
    );
    const byLocation = new Map<LocationId, { count: number; latest: string }>();
    for (const { status, request } of owned) {
      if (status !== "confirmed") continue;
      const seen = byLocation.get(request.locationId);
      byLocation.set(request.locationId, {
        count: (seen?.count ?? 0) + 1,
        latest: seen && seen.latest > request.date ? seen.latest : request.date,
      });
    }
    const [favourite] = [...byLocation]
      .filter(([, { count }]) => count >= 2)
      .sort(
        ([idA, a], [idB, b]) =>
          b.count - a.count ||
          b.latest.localeCompare(a.latest) ||
          idA.localeCompare(idB),
      );
    return {
      upcoming: owned.filter((booking) => toManaged(booking).canChange).length,
      visits: 0,
      favouriteLocation: favourite?.[0] ?? null,
    };
  }

  async function getTimesForChange(
    lookup: BookingLookup,
    search: Pick<BookingChange, "date" | "partySize">,
  ): Promise<TimeSlot[]> {
    await wait(delayMs);
    const booking = findChangeable(lookup);
    const request = { locationId: booking.request.locationId, ...search };
    const current = now();
    assertValidRequest(request, toIsoDate(current));
    return openTimes(request, current).map((time) => ({ time }));
  }

  async function changeBooking(
    lookup: BookingLookup,
    change: BookingChange,
  ): Promise<ManagedBooking> {
    await wait(delayMs);
    const booking = findChangeable(lookup);
    const request: HoldRequest = {
      locationId: booking.request.locationId,
      ...change,
    };
    const current = now();
    assertValidHoldRequest(request, toIsoDate(current));
    dropExpiredHolds(current);
    if (
      !openTimes(request, current).includes(request.time) ||
      isHeld(request, booking.id)
    ) {
      throw new SlotUnavailableError("That time is no longer available.");
    }
    const from = slotOf(booking.request);
    booking.request = request;
    record(booking.id, { kind: "changed", from, to: slotOf(request) });
    return toManaged(booking);
  }

  async function cancelBooking(lookup: BookingLookup): Promise<ManagedBooking> {
    await wait(delayMs);
    const booking = findChangeable(lookup);
    booking.status = "cancelled";
    record(booking.id, { kind: "cancelled" });
    return toManaged(booking);
  }

  /** Adds a guest's event to a booking's history, at the clock's time. */
  function record(
    bookingId: string,
    event:
      | { kind: "confirmed" | "cancelled" }
      | { kind: "changed"; from: BookingSlot; to: BookingSlot },
  ) {
    const history = histories.get(bookingId) ?? [];
    history.push({ ...event, at: now().toISOString(), by: "guest" });
    histories.set(bookingId, history);
  }

  async function getBookingTimeline(
    lookup: BookingLookup,
  ): Promise<BookingTimelineEvent[]> {
    await wait(delayMs);
    const booking = findOwned(lookup);
    return [...(histories.get(booking.id) ?? [])];
  }

  return {
    getAvailability,
    holdTable,
    releaseHold,
    confirmBooking,
    findBooking,
    listBookingsForEmail,
    getGuestStats,
    getTimesForChange,
    changeBooking,
    cancelBooking,
    getBookingTimeline,
  };
}

/** A booking's date, time and party size, for its history. */
function slotOf({ date, time, partySize }: HoldRequest) {
  return { date, time, partySize };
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
