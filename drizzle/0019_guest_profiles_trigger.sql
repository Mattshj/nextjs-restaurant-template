-- Every email a booking is written with has a guest profile (see
-- guestProfiles in lib/db/schema.ts). A trigger rather than application
-- code, so no path that writes bookings (the booking flow, the seed, a
-- script, a future staff form) can leave one out. ON CONFLICT DO NOTHING
-- makes concurrent bookings for a new email create one profile.
CREATE FUNCTION "guest_profile_for_booking"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "guest_profiles" ("email")
  VALUES (lower(NEW."guest_email"))
  ON CONFLICT ("email") DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "bookings_guest_profile"
AFTER INSERT OR UPDATE OF "guest_email" ON "bookings"
FOR EACH ROW
WHEN (coalesce(NEW."guest_email", '') <> '')
EXECUTE FUNCTION "guest_profile_for_booking"();
--> statement-breakpoint
-- Profiles for the bookings made before the trigger, dated from each
-- email's first booking.
INSERT INTO "guest_profiles" ("email", "created_at")
SELECT lower("guest_email"), min(coalesce("confirmed_at", "created_at"))
FROM "bookings"
WHERE coalesce("guest_email", '') <> ''
GROUP BY lower("guest_email")
ON CONFLICT ("email") DO NOTHING;
