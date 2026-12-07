-- Custom SQL migration (created with `pnpm db:generate --custom`): Drizzle's
-- schema builder can't express exclusion constraints, so this one is
-- written here and documented next to `bookings` in lib/db/schema.ts.
--
-- No two active bookings may overlap on the same table. Holds count, expired
-- or not: the constraint can't depend on the clock, so the availability
-- service clears an expired hold before reusing its table. Cancelled
-- bookings never block. Ranges are half-open, so a seating may start when
-- the previous one ends.

-- Needed for `=` on uuid inside a GiST index. Trusted since PostgreSQL 13,
-- so the database owner can create it without superuser rights.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- Expired holds mean nothing once the constraint exists, and before it they
-- could overlap newer holds, which would stop the constraint being added.
DELETE FROM "bookings" WHERE "status" = 'held' AND "hold_expires_at" <= now();
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
  "table_id" WITH =,
  tsrange("service_date" + "start_time", "service_date" + "end_time") WITH &&
) WHERE ("status" <> 'cancelled');
