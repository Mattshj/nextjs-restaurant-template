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

/** Where and for how many the booking form starts; null for its usual. */
export type BookingDefaults = {
  partySize: number | null;
  locationId: LocationId | null;
};

/** What a signed-in guest's account fills in on the booking form. */
export type SavedGuestDetails = Pick<GuestDetails, "name" | "email" | "phone">;

/** A message for each invalid guest detail; valid fields are absent. */
export type GuestDetailsErrors = Partial<Record<keyof GuestDetails, string>>;

/** A booking the guest has confirmed. */
export type ConfirmedBooking = {
  id: string;
  /** Short code for the guest to quote, e.g. `"7K3Q9P"` (shown as `HW-7K3Q9P`). */
  reference: string;
  request: HoldRequest;
  guestName: string;
  /**
   * When the seating ends (`HH:mm`) and the location's IANA timezone, so a
   * calendar file can say exactly when the table is the guest's.
   */
  seating: BookingSeating;
};

/** When a booking's seating ends, and where in the world it is. */
export type BookingSeating = { endTime: string; timeZone: string };

/**
 * What a guest gives to find their booking: proof of ownership until
 * bookings can be managed from a signed-in account or an emailed link.
 */
export type BookingLookup = {
  /** Without the `HW-` prefix, upper case, e.g. `"7K3Q9P"`. */
  reference: string;
  email: string;
};

/** A booking as its guest sees it when managing it. */
export type ManagedBooking = {
  reference: string;
  status: "confirmed" | "cancelled";
  request: HoldRequest;
  guestName: string;
  /** Whether it can still be changed or cancelled online: confirmed and not yet started. */
  canChange: boolean;
  /**
   * When the seating ends (`HH:mm`) and the location's IANA timezone, so a
   * calendar file can say exactly when the table is the guest's.
   */
  seating: BookingSeating;
};

/** A new date, time and party size for a booking, at the same location. */
export type BookingChange = {
  date: string;
  time: string;
  partySize: number;
};

/** A booking on a host's sheet for one day at one location. */
export type DayBooking = {
  id: string;
  /** Without the `HW-` prefix. */
  reference: string;
  status: "confirmed" | "cancelled";
  /** Marked by a host during service; `null` until then. */
  arrival: "seated" | "no_show" | null;
  /**
   * Name of the staff member who marked the arrival (or seated the
   * walk-in); `null` if unmarked, or if their account has been removed.
   */
  markedBy: string | null;
  /** `walk_in` for parties a host seated without a booking. */
  source: "online" | "walk_in";
  /** Start and end of the seating, `HH:mm`. */
  time: string;
  endTime: string;
  partySize: number;
  /** Floor name of the table, e.g. "T4". */
  table: string;
  guestName: string;
  guestPhone: string;
  /** Special requests; empty for none. */
  notes: string;
  /**
   * The guest's CRM profile, found by the booking's email; `null` for a
   * booking without one, such as a walk-in.
   */
  guestProfileId: string | null;
  /** What the guest's profile says, for badges; `null` without a profile. */
  guest: DayGuest | null;
};

/** A guest on the day sheet, from their profile. */
export type DayGuest = {
  /** Their staff tags, in display order. */
  tags: GuestProfileTag["tag"][];
  /**
   * Their bookings before this one (by day and time, at any location)
   * that a host marked seated, and marked a no-show.
   */
  visitsBefore: number;
  noShowsBefore: number;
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
export type BookingService = {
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
  /**
   * Finds a confirmed or cancelled booking by reference and email (any
   * case).
   *
   * @throws {BookingNotFoundError} if nothing matches both.
   */
  findBooking(lookup: BookingLookup): Promise<ManagedBooking>;
  /**
   * Open start times for moving a booking to another date or party size at
   * its location. The booking's own seating counts as free.
   *
   * @throws {BookingNotFoundError | BookingClosedError} if the booking
   *   can't be found or changed.
   */
  getTimesForChange(
    lookup: BookingLookup,
    search: Pick<BookingChange, "date" | "partySize">,
  ): Promise<TimeSlot[]>;
  /**
   * Moves a booking to a new date, time or party size.
   *
   * @throws {SlotUnavailableError} if no table is free then;
   *   {@link BookingNotFoundError} or {@link BookingClosedError} as above.
   */
  changeBooking(
    lookup: BookingLookup,
    change: BookingChange,
  ): Promise<ManagedBooking>;
  /**
   * Cancels a booking and frees its table.
   *
   * @throws {BookingNotFoundError | BookingClosedError} as above.
   */
  cancelBooking(lookup: BookingLookup): Promise<ManagedBooking>;
  /**
   * The confirmed and cancelled bookings made with this email (any case),
   * in `orderAccountBookings` order (lib/booking.ts): upcoming ones soonest
   * first, then past and cancelled ones, latest first. Only ever called
   * with a signed-in guest's verified email.
   */
  listBookingsForEmail(email: string): Promise<ManagedBooking[]>;
  /**
   * What a guest's account says about the bookings made with this email
   * (any case): how many are coming up, how many visits, and their
   * favourite location. Like {@link BookingService.listBookingsForEmail},
   * only ever called with a signed-in guest's verified email.
   */
  getGuestStats(email: string): Promise<GuestStats>;
  /**
   * A booking's history, oldest first: when it was made, moved,
   * cancelled, and marked by the restaurant. Found like
   * {@link BookingService.findBooking}; staff appear only as "the
   * restaurant".
   *
   * @throws {BookingNotFoundError} if nothing matches both reference and
   *   email.
   */
  getBookingTimeline(lookup: BookingLookup): Promise<BookingTimelineEvent[]>;
};

/** Counts from a guest's bookings, for their account's overview. */
export type GuestStats = {
  /** Bookings that can still be changed: confirmed and not yet started. */
  upcoming: number;
  /** Bookings a host marked seated: the times the guest came in. */
  visits: number;
  /**
   * The location with the most confirmed bookings, once it has two or
   * more; `null` until then. A tie goes to the one booked for the latest
   * day.
   */
  favouriteLocation: LocationId | null;
};

/** What happened to a booking, as its history records it. */
export type BookingEventKind =
  | "confirmed"
  | "changed"
  | "cancelled"
  | "seated"
  | "no_show"
  | "arrival_undone"
  | "walk_in";

/** A booking's date, time and party size, at one point in its history. */
export type BookingSlot = Pick<HoldRequest, "date" | "time" | "partySize">;

/**
 * One entry in a booking's history, as its guest sees it. `by` is the
 * guest or "the restaurant": never which member of staff.
 */
export type BookingTimelineEvent = {
  /** When it happened, as an ISO 8601 timestamp. */
  at: string;
  by: "guest" | "restaurant";
} & (
  | {
      kind: Exclude<BookingEventKind, "changed" | "arrival_undone">;
    }
  | { kind: "changed"; from: BookingSlot; to: BookingSlot }
  /** Which mark was undone. */
  | { kind: "arrival_undone"; undid: "seated" | "no_show" }
);

/**
 * A booking's history as staff see it: like {@link BookingTimelineEvent},
 * plus which staff member acted, where one did (`null` for the guest, or
 * once that member's account has been removed).
 */
export type StaffTimelineEvent = BookingTimelineEvent & {
  staffName: string | null;
};

/** One guest in the staff directory: who they are and how they come. */
export type GuestListing = {
  /** Their profile's id. */
  id: string;
  /** From their latest booking. */
  name: string;
  /** In lower case. */
  email: string;
  /** Bookings a host marked seated, and marked a no-show. */
  visits: number;
  noShows: number;
  /** The last day they were seated, `YYYY-MM-DD`; `null` if never. */
  lastVisit: string | null;
  /** Staff tags, in display order. */
  tags: GuestProfileTag["tag"][];
  /** Their soonest booking that hasn't started; `null` if none. */
  nextBooking: { locationId: LocationId; date: string; time: string } | null;
};

/** A guest as the restaurant's staff see them: the CRM's guest profile. */
export type GuestProfile = {
  id: string;
  /** In lower case: every booking made with it, in any case, is theirs. */
  email: string;
  /** From their latest booking. */
  name: string;
  /** The latest phone number they gave; empty if they never gave one. */
  phone: string;
  /** Whether they have a guest account with this email, confirmed. */
  hasAccount: boolean;
  /** When the profile began: their first booking, as an ISO timestamp. */
  since: string;
  stats: GuestProfileStats;
  /** Staff tags, in display order. */
  tags: GuestProfileTag[];
  /** Staff notes, newest first. */
  notes: GuestNote[];
  /** Their latest bookings, newest first; at most `GUEST_PROFILE_BOOKINGS` (lib/crm/rules.ts). */
  bookings: GuestProfileBooking[];
};

/** A tag on a guest's profile, with who added it and when. */
export type GuestProfileTag = {
  tag: "vip" | "regular" | "allergy" | "accessibility" | "do_not_book";
  /** `null` once that staff member's account has been removed. */
  addedBy: string | null;
  /** ISO 8601 timestamp. */
  addedAt: string;
};

/** A staff note on a guest's profile. */
export type GuestNote = {
  id: string;
  body: string;
  /** The staff member who wrote it; `null` once their account is removed. */
  author: string | null;
  /** ISO 8601 timestamp. */
  createdAt: string;
  /**
   * Until when the staff member reading the profile can delete it (ISO
   * 8601), if they wrote it; `null` if they can't.
   */
  deletableUntil: string | null;
};

/** Counts over all of a guest's bookings, worked out by the database. */
export type GuestProfileStats = {
  /** Confirmed and cancelled bookings (not holds). */
  bookings: number;
  /** Confirmed, not marked, and not yet started at their location. */
  upcoming: number;
  /** Bookings a host marked seated. */
  visits: number;
  noShows: number;
  cancellations: number;
  /** Over bookings that weren't cancelled, to one decimal; `null` if none. */
  averagePartySize: number | null;
  /** Where most of their bookings that weren't cancelled are; `null` if none. */
  favouriteLocation: LocationId | null;
  /** Days of their first and latest visits (`YYYY-MM-DD`); `null` if none. */
  firstVisit: string | null;
  lastVisit: string | null;
};

/** One of a guest's bookings on their profile, with its history. */
export type GuestProfileBooking = {
  id: string;
  /** Without the `HW-` prefix. */
  reference: string;
  locationId: LocationId;
  /** The location's IANA timezone, for showing when things happened. */
  timeZone: string;
  /** `YYYY-MM-DD` and `HH:mm`, at the location. */
  date: string;
  time: string;
  partySize: number;
  status: "confirmed" | "cancelled";
  arrival: "seated" | "no_show" | null;
  /** The name it was booked under, which can differ between bookings. */
  guestName: string;
  /** Special requests; empty for none. */
  notes: string;
  timeline: StaffTimelineEvent[];
};

/** A private dining enquiry, checked; `null` for what the guest left out. */
export type Enquiry = {
  name: string;
  email: string;
  phone: string | null;
  locationId: LocationId;
  /** The day of the event, `YYYY-MM-DD`. */
  date: string;
  partySize: number;
  /** In the guest's own words. */
  budget: string | null;
  occasion: string | null;
  message: string | null;
};

/** Where an enquiry is, as staff work through it. */
export type EnquiryStatus = "new" | "contacted" | "confirmed" | "closed";

/** One change to an enquiry's status. */
export type EnquiryStatusChange = {
  id: number;
  to: EnquiryStatus;
  /** The staff member who made it; `null` once their account is removed. */
  by: string | null;
  /** ISO 8601 timestamp. */
  at: string;
};

/** An enquiry as staff see it, with how its status got where it is. */
export type StaffEnquiry = Enquiry & {
  id: string;
  status: EnquiryStatus;
  /** When it was sent, as an ISO 8601 timestamp. */
  sentAt: string;
  /** The location's IANA timezone, for showing when things happened. */
  timeZone: string;
  /** Oldest first. */
  changes: EnquiryStatusChange[];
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

/** The part of {@link BookingService} the booking form uses. */
export type BookingFlowService = Pick<
  BookingService,
  "getAvailability" | "holdTable" | "releaseHold" | "confirmBooking"
>;

/**
 * The part of {@link BookingService} that changes and cancels a found
 * booking: shared by the manage-booking page and a guest's account.
 */
export type BookingChangeService = Pick<
  BookingService,
  "getTimesForChange" | "changeBooking" | "cancelBooking"
>;

/** The part of {@link BookingService} the manage-booking page uses. */
export type ManageBookingService = BookingChangeService &
  Pick<BookingService, "findBooking">;

/**
 * The part of {@link BookingService} a guest's account page uses: change,
 * cancel, and each booking's history.
 */
export type AccountBookingService = BookingChangeService &
  Pick<BookingService, "getBookingTimeline">;

/** A dish in a pickup order. */
export type OrderItem = {
  /** Its id on the menu (lib/data/menu.ts). */
  id: string;
  /** Its name when it was ordered. */
  name: string;
  quantity: number;
};

/** A day with pickup times left at a location. */
export type PickupDay = {
  /** `YYYY-MM-DD`, at the location. */
  date: string;
  /** `HH:mm`, earliest first; never empty. */
  times: string[];
};

/** When a location can still take pickup orders. */
export type PickupOptions = {
  /** Today at the location, `YYYY-MM-DD`. */
  today: string;
  /** Soonest first; days that are closed or full are left out. */
  days: PickupDay[];
};

/** A pickup order, checked and ready to place. */
export type OrderRequest = {
  locationId: LocationId;
  /** `YYYY-MM-DD` and `HH:mm`, at the location. */
  date: string;
  time: string;
  /** In menu order, named from the menu, never by the browser. */
  items: OrderItem[];
  guest: GuestDetails;
};

/** An order the guest has placed, for their confirmation. */
export type PlacedOrder = Pick<
  OrderRequest,
  "locationId" | "date" | "time" | "items"
> & {
  /** Without the `PU-` prefix. */
  reference: string;
  guestName: string;
  guestEmail: string;
};

/** What opens an order: guests don't sign in to order. */
export type OrderLookup = {
  /** Without the `PU-` prefix. */
  reference: string;
  /** The email it was placed with, in any case. */
  email: string;
};

/** An order as the guest who placed it sees it later. */
export type ManagedOrder = Omit<PlacedOrder, "guestEmail"> & {
  status: OrderStatus;
  /** Whether the guest can still cancel it online. */
  canCancel: boolean;
};

/** Pickup orders, as the guest's Server Actions use them. */
export type OrderService = {
  /** The days and times left at a location, over the pickup window. */
  getPickupOptions(locationId: LocationId): Promise<PickupOptions>;
  /**
   * Places an order and queues its confirmation email.
   *
   * @throws {OrderError} `time-unavailable` if the pickup time is full, too
   *   soon, or not one the location offers.
   */
  placeOrder(request: OrderRequest): Promise<PlacedOrder>;
  /**
   * Finds an order by reference and email.
   *
   * @throws {OrderError} `order-not-found`, whichever of them is wrong.
   */
  findOrder(lookup: OrderLookup): Promise<ManagedOrder>;
  /**
   * Cancels an order for its guest and queues the email saying so. Its
   * pickup time can then take another order.
   *
   * @throws {OrderError} `order-not-found`, or `order-closed` once it's
   *   too late to cancel online.
   */
  cancelOrder(lookup: OrderLookup): Promise<ManagedOrder>;
};

/**
 * Where a pickup order is. Guests place orders, and can cancel them for a
 * while; staff move them on.
 */
export type OrderStatus = "placed" | "ready" | "collected" | "cancelled";

/** A pickup order on the staff's list for one day at one location. */
export type DayOrder = {
  id: string;
  /** Without the `PU-` prefix. */
  reference: string;
  status: OrderStatus;
  /** `HH:mm`. */
  time: string;
  guestName: string;
  guestPhone: string;
  /** Special requests; empty for none. */
  notes: string;
  items: OrderItem[];
  /**
   * Name of the staff member who moved it to its current status; `null`
   * while it's only placed, if the guest cancelled it, or if their account
   * has been removed.
   */
  movedBy: string | null;
  /** Whether the guest cancelled it themselves. */
  cancelledByGuest: boolean;
};
