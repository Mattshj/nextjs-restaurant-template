CREATE TYPE "public"."guest_tag" AS ENUM('vip', 'regular', 'allergy', 'accessibility', 'do_not_book');--> statement-breakpoint
CREATE TABLE "guest_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"staff_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_notes_body_length" CHECK (char_length("guest_notes"."body") <= 1000 and "guest_notes"."body" ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "guest_profile_tags" (
	"profile_id" uuid NOT NULL,
	"tag" "guest_tag" NOT NULL,
	"added_by" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_profile_tags_profile_id_tag_pk" PRIMARY KEY("profile_id","tag")
);
--> statement-breakpoint
ALTER TABLE "guest_notes" ADD CONSTRAINT "guest_notes_profile_id_guest_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."guest_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_notes" ADD CONSTRAINT "guest_notes_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_profile_tags" ADD CONSTRAINT "guest_profile_tags_profile_id_guest_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."guest_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_profile_tags" ADD CONSTRAINT "guest_profile_tags_added_by_staff_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_notes_profile_idx" ON "guest_notes" USING btree ("profile_id","created_at");