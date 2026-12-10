CREATE TABLE "guest_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_profiles_email_unique" UNIQUE("email"),
	CONSTRAINT "guest_profiles_email_lower_case" CHECK ("guest_profiles"."email" = lower("guest_profiles"."email")),
	CONSTRAINT "guest_profiles_email_length" CHECK (char_length("guest_profiles"."email") between 1 and 254)
);
