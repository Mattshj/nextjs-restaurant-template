import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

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
 * Exclusion constraint on `bookings`: no two bookings that aren't cancelled
 * may overlap in time on the same table, so concurrent requests can never
 * double-book. Drizzle can't declare exclusion constraints, so it lives in
 * the custom migration `drizzle/0002_bookings_no_overlap.sql`. It counts
 * expired holds too (a constraint can't read the clock), so code that reuses
 * a table must first clear the expired holds in the way.
 */
export const BOOKINGS_NO_OVERLAP = "bookings_no_overlap";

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
    check("bookings_notes_length", sql`char_length(${table.notes}) <= 500`),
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
