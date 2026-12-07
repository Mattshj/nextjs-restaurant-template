CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	CONSTRAINT "rate_limits_attempts_positive" CHECK ("rate_limits"."attempts" >= 1)
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "holder_key" text;--> statement-breakpoint
CREATE INDEX "bookings_holder_holds_idx" ON "bookings" USING btree ("holder_key") WHERE "bookings"."status" = 'held';