-- Custom SQL migration (created with `pnpm db:generate --custom`): Drizzle's
-- schema builder can't express exclusion constraints, so this one is
-- written here and documented next to `bookings` in lib/db/schema.ts.
--
-- A no-show gives its table back: hosts can seat a walk-in there for the
-- rest of the seating. So bookings_no_overlap (0002) now ignores no-shows
-- as well as cancelled bookings. Seated bookings, including walk-ins, still
-- block their table. Undoing a no-show makes the booking count again, and
-- fails if the table has been given to someone else meanwhile.
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_no_overlap";
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
  "table_id" WITH =,
  tsrange("service_date" + "start_time", "service_date" + "end_time") WITH &&
) WHERE ("status" <> 'cancelled' AND "arrival" IS DISTINCT FROM 'no_show');
