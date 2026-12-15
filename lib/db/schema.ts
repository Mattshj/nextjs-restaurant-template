import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  uniqueIndex,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import type {
  BookingEventKind,
  BookingSlot,
  EnquiryStatus,
  OrderItem,
  OrderStatus,
} from "@/lib/types";

/**
 * Database schema for the booking engine. Migrations in `drizzle/` are
 * generated from this file with `pnpm db:generate`; never edit them by hand.
 */

/** A Hearthwick restaurant. `id` matches `LocationId` in lib/types.ts. */
export const locations = pgTable(
  "locations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    summary: text("summary").notNull(),
    /**
     * IANA timezone, e.g. "Europe/London". Decides the room's "today" and
     * same-day cut-offs. Defaults to UTC only so the column can be added to
     * existing rows; the seed sets it.
     */
    timezone: text("timezone").notNull().default("UTC"),
    /**
     * How long a table stays with one party, so the next booking on it can
     * start. 120 is a placeholder until the restaurants give real figures.
     */
    seatingMinutes: smallint("seating_minutes").notNull().default(120),
  },
  (table) => [
    check(
      "locations_seating_minutes_range",
      sql`${table.seatingMinutes} between 30 and 240`,
    ),
  ],
);

/** A physical table that can be booked, with the most guests it seats. */
export const diningTables = pgTable(
  "dining_tables",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id),
    /** Name staff use on the floor, e.g. "T4". Unique per location. */
    label: text("label").notNull(),
    seats: smallint("seats").notNull(),
  },
  (table) => [
    unique("dining_tables_location_label_unique").on(
      table.locationId,
      table.label,
    ),
    // Target of the bookings composite foreign key below.
    unique("dining_tables_id_location_unique").on(table.id, table.locationId),
    check("dining_tables_seats_range", sql`${table.seats} between 1 and 12`),
  ],
);

/**
 * Start times a location offers on a given weekday. A weekday with no rows
 * means the location is closed that day.
 */
export const serviceTimes = pgTable(
  "service_times",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id),
    /** ISO weekday: 1 = Monday … 7 = Sunday (Postgres `extract(isodow …)`). */
    weekday: smallint("weekday").notNull(),
    startTime: time("start_time").notNull(),
  },
  (table) => [
    unique("service_times_location_weekday_start_unique").on(
      table.locationId,
      table.weekday,
      table.startTime,
    ),
    check("service_times_weekday_range", sql`${table.weekday} between 1 and 7`),
  ],
);

export const bookingStatus = pgEnum("booking_status", [
  "held",
  "confirmed",
  "cancelled",
]);

/**
 * What happened when a confirmed booking's time came, as marked by a host.
 * Kept apart from `status` (the booking's lifecycle) so a mark can be
 * undone without losing what the booking was. Null until marked.
 */
export const bookingArrival = pgEnum("booking_arrival", ["seated", "no_show"]);

/** Where a booking came from: the website, or a host seating a walk-in. */
export const bookingSource = pgEnum("booking_source", ["online", "walk_in"]);

/**
 * Exclusion constraint on `bookings`: no two bookings that aren't cancelled
 * or no-shows may overlap in time on the same table, so concurrent requests
 * can never double-book. Drizzle can't declare exclusion constraints, so it
 * lives in custom migrations (`drizzle/0002_bookings_no_overlap.sql`, then
 * `0008_no_show_frees_table.sql`). It counts
 * expired holds too (a constraint can't read the clock), so code that reuses
 * a table must first clear the expired holds in the way.
 */
export const BOOKINGS_NO_OVERLAP = "bookings_no_overlap";

/**
 * Trigram index on the digits of `bookings.guest_phone`, so the staff
 * directory finds "555 0123" in "(555) 012-3456" without reading every
 * booking: `gin (regexp_replace(guest_phone, '[^0-9]', '', 'g')
 * gin_trgm_ops)`. The schema builder can't put an operator class on an
 * expression, so it lives in a custom migration, with `CREATE EXTENSION
 * pg_trgm`, which the other trigram indexes need first.
 */
export const GUEST_SEARCH_PHONE_INDEX = "bookings_guest_phone_digits_trgm_idx";

/**
 * A table reserved for a party. A short-lived hold is a booking with status
 * `held` and an expiry time, so holds and confirmed bookings share one table
 * and one set of constraints, including {@link BOOKINGS_NO_OVERLAP}.
 */
export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id),
    tableId: uuid("table_id").notNull(),
    serviceDate: date("service_date").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    partySize: smallint("party_size").notNull(),
    status: bookingStatus("status").notNull(),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    /**
     * Pseudonymous key of the client that placed a hold (lib/client-key.ts),
     * used to cap live holds per client. Null for bookings made without one,
     * e.g. by staff or scripts.
     */
    holderKey: text("holder_key"),
    /**
     * Short code the guest quotes, e.g. "7K3Q9P" (shown as HW-7K3Q9P). Set
     * when the booking is confirmed.
     */
    reference: text("reference"),
    // Contact details for this booking, as the guest gave them. Kept on the
    // booking rather than in a guest record: addresses aren't verified yet,
    // so one booking must never change details another booking relies on.
    guestName: text("guest_name"),
    guestEmail: text("guest_email"),
    guestPhone: text("guest_phone"),
    /** Special requests, e.g. a high chair or an allergy. */
    notes: text("notes"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Seated or no-show, once a host marks it; see {@link bookingArrival}. */
    arrival: bookingArrival("arrival"),
    arrivalMarkedAt: timestamp("arrival_marked_at", { withTimezone: true }),
    /**
     * The staff member who made the mark (or seated the walk-in). Null if
     * their account has since been removed: the mark stays, who made it
     * is forgotten.
     */
    arrivalMarkedBy: uuid("arrival_marked_by").references(
      (): AnyPgColumn => staff.id,
      { onDelete: "set null" },
    ),
    source: bookingSource("source").notNull().default("online"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Composite key: the table must belong to the booking's location, so a
    // Downtown booking can never point at a Riverside table.
    foreignKey({
      name: "bookings_table_location_fk",
      columns: [table.tableId, table.locationId],
      foreignColumns: [diningTables.id, diningTables.locationId],
    }),
    index("bookings_location_date_idx").on(table.locationId, table.serviceDate),
    // A guest's account lists their bookings by email, in any case.
    index("bookings_guest_email_idx").on(sql`lower(${table.guestEmail})`),
    // The staff directory finds guests by a part of a name, or a typo in one
    // (ILIKE and pg_trgm's %>). The pg_trgm extension, and the index on
    // phone digits the schema builder can't express, are in the custom
    // migration that comes before this index: see GUEST_SEARCH_PHONE_INDEX.
    index("bookings_guest_name_trgm_idx").using(
      "gin",
      table.guestName.op("gin_trgm_ops"),
    ),
    // Counting a client's live holds only ever looks at held rows.
    index("bookings_holder_holds_idx")
      .on(table.holderKey)
      .where(sql`${table.status} = 'held'`),
    check(
      "bookings_party_size_range",
      sql`${table.partySize} between 1 and 12`,
    ),
    // Assumes every seating ends before midnight; revisit if late seatings
    // ever cross into the next day.
    check("bookings_time_order", sql`${table.endTime} > ${table.startTime}`),
    // Holds must expire; other statuses must not carry an expiry.
    check(
      "bookings_hold_expiry",
      sql`(${table.status} = 'held') = (${table.holdExpiresAt} is not null)`,
    ),
    unique("bookings_reference_unique").on(table.reference),
    // A confirmed booking always says who it's for, how to quote it and when
    // it was confirmed.
    check(
      "bookings_confirmed_details",
      sql`${table.status} <> 'confirmed' or (${table.guestName} is not null and ${table.reference} is not null and ${table.confirmedAt} is not null)`,
    ),
    // Cancelled bookings say when, and only they do.
    check(
      "bookings_cancelled_at",
      sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`,
    ),
    // Only confirmed bookings are seated or no-shows, and a mark says when.
    check(
      "bookings_arrival_confirmed",
      sql`${table.arrival} is null or ${table.status} = 'confirmed'`,
    ),
    check(
      "bookings_arrival_marked_at",
      sql`(${table.arrival} is null) = (${table.arrivalMarkedAt} is null)`,
    ),
    // Who marked it goes with the mark, and is cleared when it's undone.
    check(
      "bookings_arrival_marked_by",
      sql`${table.arrivalMarkedBy} is null or ${table.arrival} is not null`,
    ),
    check("bookings_notes_length", sql`char_length(${table.notes}) <= 500`),
  ],
);

/**
 * One row per email that bookings have been made with: the restaurant's
 * view of a guest, for staff (the CRM). It holds no contact details of its
 * own: bookings keep theirs, and a profile finds its bookings by
 * `lower(guest_email)` (the `bookings_guest_email_idx` index), so a
 * profile can never disagree with them. Independent of guest accounts:
 * most guests never make one, and deleting one leaves the profile.
 *
 * Kept in step by the `bookings_guest_profile` trigger (custom migration
 * `drizzle/0019_guest_profiles_trigger.sql`): any booking written with an
 * email, by any code path, creates the profile if it's missing, with
 * `ON CONFLICT DO NOTHING` so concurrent bookings for a new email make
 * one. The same migration backfills profiles for existing bookings.
 */
export const guestProfiles = pgTable(
  "guest_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("guest_profiles_email_unique").on(table.email),
    // The staff directory finds guests by a part of their email, or a typo.
    index("guest_profiles_email_trgm_idx").using(
      "gin",
      table.email.op("gin_trgm_ops"),
    ),
    // Bookings match it with lower(guest_email), so it's stored that way.
    check(
      "guest_profiles_email_lower_case",
      sql`${table.email} = lower(${table.email})`,
    ),
    check(
      "guest_profiles_email_length",
      sql`char_length(${table.email}) between 1 and 254`,
    ),
  ],
);

/** What staff can tag a guest with; labels are in `lib/crm/rules.ts`. */
export const guestTags = [
  "vip",
  "regular",
  "allergy",
  "accessibility",
  "do_not_book",
] as const;
export const guestTag = pgEnum("guest_tag", guestTags);

/**
 * Staff notes on a guest, newest first on their profile. Append-only:
 * the only change is a note's own author deleting it soon after adding
 * it (`NOTE_DELETE_MINUTES`), which `deleteGuestNote` checks in its
 * `DELETE … WHERE`. Notes go with their profile, and keep their text
 * when their author's account is removed. Never shown to guests.
 */
export const guestNotes = pgTable(
  "guest_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => guestProfiles.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").references((): AnyPgColumn => staff.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("guest_notes_profile_idx").on(table.profileId, table.createdAt),
    check(
      "guest_notes_body_length",
      // btrim() only strips spaces, so a note of newlines would pass it:
      // require a character that isn't whitespace of any kind.
      sql`char_length(${table.body}) <= 1000 and ${table.body} ~ '[^[:space:]]'`,
    ),
  ],
);

/**
 * Tags on a guest, e.g. VIP or an allergy, at most one of each (the
 * primary key, so two staff adding the same tag at once make one row).
 * Each says who added it and when. Never shown to guests.
 */
export const guestProfileTags = pgTable(
  "guest_profile_tags",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => guestProfiles.id, { onDelete: "cascade" }),
    tag: guestTag("tag").notNull(),
    addedBy: uuid("added_by").references((): AnyPgColumn => staff.id, {
      onDelete: "set null",
    }),
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.profileId, table.tag] })],
);

/** Where a pickup order is, from placed to collected, or cancelled. */
export const orderStatuses = [
  "placed",
  "ready",
  "collected",
  "cancelled",
] as const satisfies readonly OrderStatus[];
export const orderStatus = pgEnum("order_status", orderStatuses);

/**
 * Food ordered for pickup (lib/db/orders.ts). No prices: they are still
 * placeholders on the menu, and the guest pays on collection. At most
 * `ORDERS_PER_PICKUP_TIME` (lib/orders.ts) orders that aren't cancelled
 * share a location and pickup time: a check can't count other rows, so
 * `placeOrder` counts them under an advisory lock.
 */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id),
    /** Short code the guest quotes, e.g. "7K3Q9P" (shown as PU-7K3Q9P). */
    reference: text("reference").notNull(),
    // The location's wall-clock day and time, like a booking's.
    pickupDate: date("pickup_date").notNull(),
    pickupTime: time("pickup_time").notNull(),
    status: orderStatus("status").notNull().default("placed"),
    guestName: text("guest_name").notNull(),
    guestEmail: text("guest_email").notNull(),
    guestPhone: text("guest_phone").notNull(),
    /** Special requests, e.g. an allergy. Null for none. */
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("orders_reference_unique").on(table.reference),
    // Serves a day's orders by pickup time, and counting those at one time.
    index("orders_location_pickup_idx").on(
      table.locationId,
      table.pickupDate,
      table.pickupTime,
    ),
    check(
      "orders_guest_name_length",
      sql`char_length(${table.guestName}) <= 100 and ${table.guestName} ~ '[^[:space:]]'`,
    ),
    check(
      "orders_guest_email_length",
      sql`char_length(${table.guestEmail}) <= 254 and ${table.guestEmail} ~ '[^[:space:]]'`,
    ),
    check(
      "orders_guest_phone_length",
      sql`char_length(${table.guestPhone}) <= 30 and ${table.guestPhone} ~ '[^[:space:]]'`,
    ),
    check(
      "orders_notes_length",
      sql`${table.notes} is null or (char_length(${table.notes}) <= 500 and ${table.notes} ~ '[^[:space:]]')`,
    ),
  ],
);

/**
 * The dishes in an order, one row per dish. The name is kept as ordered,
 * beside the menu's id (lib/data/menu.ts), so renaming a dish or taking it
 * off the menu never changes what a guest asked for.
 */
export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    menuItemId: text("menu_item_id").notNull(),
    name: text("name").notNull(),
    quantity: smallint("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.menuItemId] }),
    check(
      "order_items_menu_item_id_length",
      sql`char_length(${table.menuItemId}) <= 100 and ${table.menuItemId} ~ '[^[:space:]]'`,
    ),
    check(
      "order_items_name_length",
      sql`char_length(${table.name}) <= 100 and ${table.name} ~ '[^[:space:]]'`,
    ),
    // DISH_QUANTITY_MAX (lib/orders.ts).
    check(
      "order_items_quantity_range",
      sql`${table.quantity} between 1 and 10`,
    ),
  ],
);

/**
 * Each move of an order (ready, collected or cancelled), who made it and
 * when, written in the same transaction as the move. Staff make them all,
 * apart from a guest cancelling their own order. An order never goes back,
 * so it reaches each status at most once (the primary key). Guests place
 * orders, so `placed` isn't a move: `orders.created_at`
 * says when that was.
 */
export const orderMoves = pgTable(
  "order_moves",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: orderStatus("status").notNull(),
    /** Null for a guest, or once that member of staff's account has been removed. */
    staffId: uuid("staff_id").references((): AnyPgColumn => staff.id, {
      onDelete: "set null",
    }),
    /** Tells a guest's move from one whose staff account has gone. */
    byGuest: boolean("by_guest").notNull().default(false),
    movedAt: timestamp("moved_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.status] }),
    check("order_moves_not_placed", sql`${table.status} <> 'placed'`),
    check(
      "order_moves_by_guest",
      sql`not ${table.byGuest} or (${table.status} = 'cancelled' and ${table.staffId} is null)`,
    ),
  ],
);

/** Emails about a booking; each row of these kinds names its booking. */
export const bookingEmailKinds = [
  "booking_confirmed",
  "booking_changed",
  "booking_cancelled",
  "booking_reminder",
] as const;

/** Emails about a guest account; they have no booking. */
export const accountEmailKinds = [
  "account_verification",
  "account_exists",
  "password_reset",
] as const;

/** Emails about a pickup order; each row of these kinds names its order. */
export const orderEmailKinds = ["order_confirmed", "order_cancelled"] as const;

/** Emails about a private dining enquiry; each stands alone. */
export const enquiryEmailKinds = ["enquiry_received"] as const;

export type BookingEmailKind = (typeof bookingEmailKinds)[number];
export type AccountEmailKind = (typeof accountEmailKinds)[number];
export type OrderEmailKind = (typeof orderEmailKinds)[number];
export type EnquiryEmailKind = (typeof enquiryEmailKinds)[number];
export type EmailKind =
  BookingEmailKind | AccountEmailKind | OrderEmailKind | EnquiryEmailKind;

/**
 * Which email an outbox row is. Each new kind gets a new type rather than
 * `ALTER TYPE … ADD VALUE`, which PostgreSQL can't use in the transaction
 * that adds it (the reminder index below uses `booking_reminder`). The
 * column can only change type once the checks and indexes that compare it
 * are gone, so migration 0026 drops them, 0027 moves the column and puts
 * them back, and 0028 drops the old type.
 */
export const emailMessageKind = pgEnum("email_message_kind", [
  ...bookingEmailKinds,
  ...accountEmailKinds,
  ...orderEmailKinds,
  ...enquiryEmailKinds,
]);

/** Where an email is in the outbox: waiting, sent, or given up on. */
export const emailStatus = pgEnum("email_status", [
  "pending",
  "sent",
  "failed",
]);

/**
 * The booking details an email describes, as they were when it was queued,
 * so a later change can't alter an email about an earlier one.
 */
export type BookingEmailDetails = {
  /** Without the `HW-` prefix. */
  reference: string;
  guestName: string;
  locationId: string;
  /** `YYYY-MM-DD` and `HH:mm`. */
  date: string;
  time: string;
  partySize: number;
};

/**
 * What an account email needs: who it greets and, for verification and
 * password reset, the link with its token. The link is set to `null` once
 * the email is sent or given up on, so the database keeps no live token;
 * `account_exists` has none, as its links carry no token.
 */
export type AccountEmailDetails = {
  name: string;
  url: string | null;
};

/** The order an email describes, as it was when the email was queued. */
export type OrderEmailDetails = {
  /** Without the `PU-` prefix. */
  reference: string;
  guestName: string;
  locationId: string;
  /** `YYYY-MM-DD` and `HH:mm`. */
  date: string;
  time: string;
  items: Pick<OrderItem, "name" | "quantity">[];
  /** On a cancelled order's email, when it was the guest who cancelled. */
  cancelledBy?: "guest";
};

/**
 * What an enquiry's acknowledgement repeats back. Not the guest's own
 * words (message, occasion, budget): anyone can type someone else's email
 * into the form, and it mustn't carry their text to a stranger.
 */
export type EnquiryEmailDetails = {
  name: string;
  locationId: string;
  /** `YYYY-MM-DD`. */
  date: string;
  partySize: number;
};

/** An email's kind with the details it is written from. */
export type BookingEmail = {
  kind: BookingEmailKind;
  details: BookingEmailDetails;
};
export type AccountEmail = {
  kind: AccountEmailKind;
  details: AccountEmailDetails;
};
export type EnquiryEmail = {
  kind: EnquiryEmailKind;
  details: EnquiryEmailDetails;
};

export type OrderEmail = {
  kind: OrderEmailKind;
  details: OrderEmailDetails;
};

/** An outbox row's kind, booking and details, which go together. */
export type OutboxEmailContent =
  | (BookingEmail & { bookingId: string })
  | ((AccountEmail | EnquiryEmail) & { bookingId: null })
  | (OrderEmail & { bookingId: null; orderId: string });

/**
 * Transactional outbox for guest emails (lib/db/outbox.ts). A booking
 * email is written in the same transaction as the booking change it
 * reports, so a change is never made without its email queued, nor an
 * email queued for a change that rolled back. Account emails (verifying
 * an email, password resets) and enquiry emails have no booking, and a
 * pickup order's emails name their order instead. The background worker
 * sends due rows; see docs/architecture/c4.md.
 */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: emailMessageKind("kind").notNull(),
    /** Set for booking emails only (`email_outbox_booking_kind`). */
    bookingId: uuid("booking_id").references(() => bookings.id, {
      onDelete: "cascade",
    }),
    /** Set for order emails only (`email_outbox_order_kind`). */
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "cascade",
    }),
    /** The guest's address when the email was queued. */
    recipient: text("recipient").notNull(),
    details: jsonb("details")
      .$type<
        | BookingEmailDetails
        | AccountEmailDetails
        | OrderEmailDetails
        | EnquiryEmailDetails
      >()
      .notNull(),
    status: emailStatus("status").notNull().default("pending"),
    /** Send attempts so far, counted when a worker claims the row. */
    attempts: smallint("attempts").notNull().default(0),
    /** When a pending row is next due to be sent. */
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /**
     * A worker's claim on the row, until this time. If the worker dies
     * mid-send, the lease runs out and another worker takes the row over.
     */
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /** Why the last attempt failed, for whoever investigates. */
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Workers only ever look for pending rows that are due.
    index("email_outbox_due_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.status} = 'pending'`),
    index("email_outbox_booking_idx").on(table.bookingId),
    index("email_outbox_order_idx").on(table.orderId),
    // One reminder per booking and time: concurrent workers can't queue
    // two, and a booking moved to a new time can be reminded again.
    uniqueIndex("email_outbox_reminder_once")
      .on(
        table.bookingId,
        sql`(${table.details} ->> 'date')`,
        sql`(${table.details} ->> 'time')`,
      )
      .where(sql`${table.kind} = 'booking_reminder'`),
    check("email_outbox_attempts", sql`${table.attempts} >= 0`),
    // Sent rows say when, and only they do.
    check(
      "email_outbox_sent_at",
      sql`(${table.status} = 'sent') = (${table.sentAt} is not null)`,
    ),
    // Booking emails name their booking; account and enquiry emails have none.
    check(
      "email_outbox_booking_kind",
      sql`(${table.kind} in (${sql.raw(
        bookingEmailKinds.map((kind) => `'${kind}'`).join(", "),
      )})) = (${table.bookingId} is not null)`,
    ),
    // Order emails name their order; the others have none.
    check(
      "email_outbox_order_kind",
      sql`(${table.kind} in (${sql.raw(
        orderEmailKinds.map((kind) => `'${kind}'`).join(", "),
      )})) = (${table.orderId} is not null)`,
    ),
  ],
);

/** Every kind of booking event, in the order a booking's life runs. */
export const bookingEventKinds = [
  "confirmed",
  "changed",
  "cancelled",
  "walk_in",
  "seated",
  "no_show",
  "arrival_undone",
] as const satisfies readonly BookingEventKind[];

/** Events only a host makes: marking arrivals and seating walk-ins. */
export const staffEventKinds = [
  "walk_in",
  "seated",
  "no_show",
  "arrival_undone",
] as const satisfies readonly BookingEventKind[];

/** What happened to a booking. New types, rather than values on others. */
export const bookingEventKind = pgEnum("booking_event_kind", bookingEventKinds);
/** Who did it: the guest, or a member of staff. */
export const bookingActor = pgEnum("booking_actor", ["guest", "staff"]);

/** An event's kind with the details it carries, which go together. */
export type BookingEventContent =
  | {
      kind: Exclude<BookingEventKind, "changed" | "arrival_undone">;
      details: Record<string, never>;
    }
  | { kind: "changed"; details: { from: BookingSlot; to: BookingSlot } }
  | {
      kind: "arrival_undone";
      details: { undid: "seated" | "no_show" };
    };

/**
 * Who made an event. A staff event names the member of staff until their
 * account is removed.
 */
export type BookingEventActor =
  | { actor: "guest"; staffId: null }
  | { actor: "staff"; staffId: string | null };

/**
 * Append-only history of each booking (lib/db/booking-events.ts). Every
 * change to a booking writes its event in the same transaction, so a
 * change is never made without its event, nor an event recorded for a
 * change that rolled back. Holds have none: a booking's history starts
 * when it is confirmed, or seated as a walk-in.
 *
 * `id` is an identity column, so events made in the same instant still
 * have an order.
 */
export const bookingEvents = pgTable(
  "booking_events",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    kind: bookingEventKind("kind").notNull(),
    actor: bookingActor("actor").notNull(),
    /**
     * The member of staff who made it, for staff events only. Null if
     * their account has since been removed: the event stays.
     */
    staffId: uuid("staff_id").references((): AnyPgColumn => staff.id, {
      onDelete: "set null",
    }),
    details: jsonb("details")
      .$type<BookingEventContent["details"]>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // A booking's history is always read whole, in order.
    index("booking_events_booking_idx").on(table.bookingId, table.createdAt),
    // Only staff events name a member of staff.
    check(
      "booking_events_staff_actor",
      sql`${table.staffId} is null or ${table.actor} = 'staff'`,
    ),
    // Marking arrivals and seating walk-ins is for staff only.
    check(
      "booking_events_staff_kinds",
      sql`${table.kind} not in (${sql.raw(
        staffEventKinds.map((kind) => `'${kind}'`).join(", "),
      )}) or ${table.actor} = 'staff'`,
    ),
    // A change records where the booking moved from and to. The `?&` on the
    // keys comes first: a missing key would make jsonb_typeof null, and a
    // check that comes out null passes.
    check(
      "booking_events_changed_details",
      sql`${table.kind} <> 'changed' or (${table.details} ?& array['from', 'to'] and jsonb_typeof(${table.details} -> 'from') = 'object' and jsonb_typeof(${table.details} -> 'to') = 'object' and (${table.details} -> 'from') ?& array['date', 'time', 'partySize'] and (${table.details} -> 'to') ?& array['date', 'time', 'partySize'])`,
    ),
  ],
);

/**
 * Where an enquiry is, as staff work through it. Labels and what each
 * means are in `lib/enquiries/rules.ts`.
 */
export const enquiryStatuses = [
  "new",
  "contacted",
  "confirmed",
  "closed",
] as const satisfies readonly EnquiryStatus[];
export const enquiryStatus = pgEnum("enquiry_status", enquiryStatuses);

/**
 * Private dining enquiries, as sent from `/private-dining`
 * (lib/db/enquiries.ts). An enquiry reserves nothing: staff read it at
 * `/host/enquiries`, reply by hand and move it through the statuses.
 * Optional answers are null when the guest left them out, never blank.
 *
 * The limits match `validateEnquiry` (lib/enquiries/rules.ts). A field is
 * blank unless it has a character that isn't whitespace: btrim() strips
 * only spaces, so it would let a newline through.
 */
export const enquiries = pgTable(
  "enquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guestName: text("guest_name").notNull(),
    guestEmail: text("guest_email").notNull(),
    guestPhone: text("guest_phone"),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id),
    eventDate: date("event_date").notNull(),
    partySize: smallint("party_size").notNull(),
    /** In the guest's own words, e.g. "about 60 a head": never a price we quote. */
    budget: text("budget"),
    occasion: text("occasion"),
    message: text("message"),
    status: enquiryStatus("status").notNull().default("new"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Staff list enquiries by status, newest first.
    index("enquiries_status_created_idx").on(table.status, table.createdAt),
    check(
      "enquiries_guest_name",
      sql`char_length(${table.guestName}) <= 100 and ${table.guestName} ~ '[^[:space:]]'`,
    ),
    check(
      "enquiries_guest_email",
      sql`char_length(${table.guestEmail}) <= 254 and ${table.guestEmail} ~ '^[^[:space:]@]+@[^[:space:]@]+$'`,
    ),
    check(
      "enquiries_guest_phone",
      sql`${table.guestPhone} is null or (char_length(${table.guestPhone}) <= 30 and ${table.guestPhone} ~ '[0-9]')`,
    ),
    // Three digits catches typing slips; it says nothing about a room's size.
    check(
      "enquiries_party_size_range",
      sql`${table.partySize} between 2 and 999`,
    ),
    // From the day it was sent to two years on, with a day either side: the
    // day is the location's, and this is judged in UTC.
    check(
      "enquiries_event_date_range",
      sql`${table.eventDate} between (${table.createdAt} at time zone 'UTC')::date - 1 and (${table.createdAt} at time zone 'UTC')::date + 731`,
    ),
    check(
      "enquiries_budget",
      sql`${table.budget} is null or (char_length(${table.budget}) <= 100 and ${table.budget} ~ '[^[:space:]]')`,
    ),
    check(
      "enquiries_occasion",
      sql`${table.occasion} is null or (char_length(${table.occasion}) <= 100 and ${table.occasion} ~ '[^[:space:]]')`,
    ),
    check(
      "enquiries_message",
      sql`${table.message} is null or (char_length(${table.message}) <= 1000 and ${table.message} ~ '[^[:space:]]')`,
    ),
  ],
);

/**
 * Append-only record of each status change to an enquiry: from what, to
 * what, when and by whom. Written in the same transaction as the change,
 * as `booking_events` is for bookings. Never shown to guests.
 */
export const enquiryStatusChanges = pgTable(
  "enquiry_status_changes",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    enquiryId: uuid("enquiry_id")
      .notNull()
      .references(() => enquiries.id, { onDelete: "cascade" }),
    fromStatus: enquiryStatus("from_status").notNull(),
    toStatus: enquiryStatus("to_status").notNull(),
    /** Null once their account has been removed: the change stays. */
    staffId: uuid("staff_id").references((): AnyPgColumn => staff.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("enquiry_status_changes_enquiry_idx").on(table.enquiryId, table.id),
    check(
      "enquiry_status_changes_differ",
      sql`${table.fromStatus} <> ${table.toStatus}`,
    ),
  ],
);

/**
 * Fixed-window counters for rate limits (lib/db/rate-limit.ts), shared by
 * every server instance. One row per limited key, e.g. `hold:<client key>`;
 * a stale window restarts on the next attempt, so old rows are harmless.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    windowStartedAt: timestamp("window_started_at", {
      withTimezone: true,
    }).notNull(),
    attempts: integer("attempts").notNull(),
  },
  (table) => [
    check("rate_limits_attempts_positive", sql`${table.attempts} >= 1`),
  ],
);

export type Location = typeof locations.$inferSelect;
export type DiningTable = typeof diningTables.$inferSelect;
export type ServiceTime = typeof serviceTimes.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
/**
 * An outbox row, with its kind, booking and details typed together; the
 * `email_outbox_booking_kind` check keeps them that way in the database.
 */
export type OutboxEmail = Omit<
  typeof emailOutbox.$inferSelect,
  keyof OutboxEmailContent
> &
  OutboxEmailContent;

/*
 * Staff accounts, used by Better Auth (lib/auth/server.ts) through its
 * Drizzle adapter, which maps its `user`, `session`, `account` and
 * `verification` models onto these tables. Column keys follow Better
 * Auth's field names; ids are UUIDs generated by PostgreSQL. Guest
 * accounts have their own tables, further down.
 */

/** What a staff member may do. Hosts run service; managers also run the rooms. */
export const STAFF_ROLES = ["host", "manager"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** A member of staff who can sign in (Better Auth's `user`). */
export const staff = pgTable(
  "staff",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Stored in lower case, so one person can't hold two accounts. */
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    role: text("role", { enum: STAFF_ROLES }).notNull().default("host"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("staff_role", sql`${table.role} in ('host', 'manager')`),
    check(
      "staff_email_lower_case",
      sql`${table.email} = lower(${table.email})`,
    ),
  ],
);

/**
 * A signed-in browser (Better Auth's `session`). The cookie holds the
 * token; deleting the row signs that browser out. IP addresses are not
 * recorded (`ip_address` stays empty), in line with lib/client-key.ts.
 */
export const staffSessions = pgTable(
  "staff_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("staff_sessions_user_idx").on(table.userId)],
);

/**
 * How a staff member signs in (Better Auth's `account`). Today only
 * `credential`: an email and a scrypt password hash, never the password.
 */
export const staffAccounts = pgTable(
  "staff_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    password: text("password"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("staff_accounts_user_idx").on(table.userId),
    unique("staff_accounts_provider_account").on(
      table.providerId,
      table.accountId,
    ),
  ],
);

/**
 * Short-lived tokens Better Auth issues, e.g. for password resets (Better
 * Auth's `verification`). Unused until those flows exist.
 */
export const authVerifications = pgTable(
  "auth_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("auth_verifications_identifier_idx").on(table.identifier)],
);

/*
 * Guest accounts, used by a second Better Auth instance (lib/accounts)
 * through the same Drizzle adapter mapping as staff. They are a separate
 * identity: a guest's session is a row in `guest_sessions` under the
 * `hw-guest` cookie, so it can never open a staff page, and a staff
 * session can never open a guest one. A guest's bookings are found by
 * their verified email, not by a link from `bookings`.
 */

/** A guest who can sign in (Better Auth's `user`). */
export const guests = pgTable(
  "guests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Stored in lower case, so one address can't hold two accounts. */
    email: text("email").notNull().unique(),
    /** Set once the guest follows the link in the verification email. */
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    phone: text("phone"),
    /**
     * Whether bookings made with this email get a reminder the day before.
     * Only a confirmed email's choice counts (lib/db/reminders.ts).
     */
    reminderEmails: boolean("reminder_emails").notNull().default(true),
    /** The party size the booking form starts at; null for the usual 2. */
    defaultPartySize: smallint("default_party_size"),
    /** The location the booking form starts at; null for the first one. */
    favouriteLocationId: text("favourite_location_id").references(
      () => locations.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // The online booking's party sizes (PARTY_SIZE_MIN–MAX, lib/booking.ts).
    check(
      "guests_default_party_size",
      sql`${table.defaultPartySize} is null or ${table.defaultPartySize} between 1 and 12`,
    ),
    check(
      "guests_email_lower_case",
      sql`${table.email} = lower(${table.email})`,
    ),
    // The same limits as a booking's guest details (lib/booking.ts).
    check(
      "guests_name_length",
      sql`char_length(trim(${table.name})) between 1 and 100`,
    ),
    check("guests_email_length", sql`char_length(${table.email}) <= 254`),
    check(
      "guests_phone_length",
      sql`${table.phone} is null or char_length(${table.phone}) <= 30`,
    ),
  ],
);

/**
 * A signed-in guest's browser (Better Auth's `session`), like
 * `staff_sessions`: deleting the row signs that browser out, and no IP
 * address is kept.
 */
export const guestSessions = pgTable(
  "guest_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => guests.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("guest_sessions_user_idx").on(table.userId)],
);

/**
 * How a guest signs in (Better Auth's `account`): `credential`, an email
 * and a scrypt password hash.
 */
export const guestAccounts = pgTable(
  "guest_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => guests.id, { onDelete: "cascade" }),
    password: text("password"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("guest_accounts_user_idx").on(table.userId),
    unique("guest_accounts_provider_account").on(
      table.providerId,
      table.accountId,
    ),
  ],
);

/**
 * Short-lived tokens the guest Better Auth instance stores, such as
 * password reset tokens. (Email verification tokens are signed and
 * expire on their own, so they aren't stored.)
 */
export const guestVerifications = pgTable(
  "guest_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("guest_verifications_identifier_idx").on(table.identifier)],
);
