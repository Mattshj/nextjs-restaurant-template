/** Shared domain types. Keep one definition per concept here. */

/** URL-safe identifier for a restaurant location, used in links and booking requests. */
export type LocationId = "downtown" | "riverside" | "old-town";

/** One Hearthwick restaurant. */
export type Location = {
  id: LocationId;
  name: string;
  /** One-line description of what makes this room different. */
  summary: string;
  /** Street address. Stays a placeholder until real content is provided. */
  address: string;
};

/** A dish shown on the homepage. */
export type Dish = {
  name: string;
  /** Display price. Stays a placeholder until real content is provided. */
  price: string;
  description: string;
  /** Dietary and editorial labels, e.g. "Vegetarian" or "Chef's pick". */
  labels: readonly string[];
};

/** A navigation link. */
export type NavLink = {
  label: string;
  href: string;
};

/** A guest's search for open tables. */
export type AvailabilityRequest = {
  locationId: LocationId;
  /** Calendar date in local time, as `YYYY-MM-DD`. */
  date: string;
  partySize: number;
};

/** A bookable start time. */
export type TimeSlot = {
  /** Local start time in 24-hour `HH:mm` format, e.g. `"19:00"`. */
  time: string;
};

/** A request to hold one slot while the guest completes the booking. */
export type HoldRequest = AvailabilityRequest & {
  /** Start time in `HH:mm`, taken from a {@link TimeSlot}. */
  time: string;
};

/** A table reserved for a short time so no one else can take it mid-booking. */
export type TableHold = {
  id: string;
  request: HoldRequest;
  expiresAt: Date;
};

/** What a guest tells us to complete a booking. */
export type GuestDetails = {
  name: string;
  email: string;
  phone: string;
  /** Special requests, e.g. a high chair or an allergy. Empty for none. */
  notes: string;
};

/** A message for each invalid guest detail; valid fields are absent. */
export type GuestDetailsErrors = Partial<Record<keyof GuestDetails, string>>;

/** A booking the guest has confirmed. */
export type ConfirmedBooking = {
  id: string;
  /** Short code for the guest to quote, e.g. `"7K3Q9P"` (shown as `HW-7K3Q9P`). */
  reference: string;
  request: HoldRequest;
  guestName: string;
};

/**
 * Who is asking for a hold. Set on the server only (from the request, never
 * from guest input), so per-client limits apply.
 */
export type HoldClient = {
  /** Pseudonymous, stable key for the client; see lib/client-key.ts. */
  key: string;
};

/**
 * Source of table availability. The booking UI depends only on this type,
 * so the PostgreSQL service, the in-memory mock and the Server Action
 * adapter the browser uses are interchangeable.
 */
export type AvailabilityService = {
  /** Open start times for the request, earliest first. Empty when fully booked. */
  getAvailability(request: AvailabilityRequest): Promise<TimeSlot[]>;
  /**
   * Holds a table for `HOLD_MINUTES` (lib/booking.ts); rejects if the slot
   * is gone. With a `client`, also rejects with `HoldLimitError` when that
   * client already has `MAX_LIVE_HOLDS_PER_CLIENT` live holds. The browser
   * adapter leaves `client` out: the Server Action adds it.
   */
  holdTable(request: HoldRequest, client?: HoldClient): Promise<TableHold>;
  /**
   * Gives a held table back before its hold expires, e.g. when the guest
   * picks another time. Releasing an unknown or expired hold is a no-op.
   */
  releaseHold(holdId: string): Promise<void>;
  /**
   * Turns a live hold into a confirmed booking for the guest. Details must
   * already be valid (`parseGuestDetails` in lib/booking.ts).
   *
   * @throws {HoldExpiredError} if the hold has expired, was released, was
   *   already confirmed or never existed.
   */
  confirmBooking(
    holdId: string,
    details: GuestDetails,
  ): Promise<ConfirmedBooking>;
};

/**
 * Counts attempts per key in a fixed time window, e.g. hold requests per
 * client. Implementations: PostgreSQL (lib/db/rate-limit.ts), shared by
 * every server instance, and in memory (lib/mock/rate-limit.ts).
 */
export type RateLimiter = {
  /**
   * Records one attempt for `key`.
   *
   * @returns `true` while the key is within its limit, `false` once over it.
   */
  consume(key: string): Promise<boolean>;
};
