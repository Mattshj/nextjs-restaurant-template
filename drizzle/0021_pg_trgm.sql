-- Trigram matching for the staff guest directory (lib/db/guest-directory.ts):
-- fuzzy and substring search on names, emails and phone numbers. The
-- extension comes first, because the trigram indexes in the next migration
-- use its operator class.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
-- GUEST_SEARCH_PHONE_INDEX in lib/db/schema.ts: the digits of each phone
-- number, so "555 0123" finds "(555) 012-3456". The schema builder can't
-- put an operator class on an expression.
CREATE INDEX "bookings_guest_phone_digits_trgm_idx" ON "bookings" USING gin ((regexp_replace("guest_phone", '[^0-9]', '', 'g')) gin_trgm_ops);
