import { sql } from "drizzle-orm";

import { createDb, getDatabaseUrl } from "@/lib/db/client";

/**
 * Refuses to touch a database whose name doesn't end in `_test`, so a
 * misconfigured TEST_DATABASE_URL can't wipe development data.
 */
export function assertTestDatabase(url: string) {
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith("_test")) {
    throw new Error(
      `TEST_DATABASE_URL must point at a database ending in "_test" (got "${name}").`,
    );
  }
}

/** Connects to the test database, with Postgres notices silenced. */
export function connectTestDb() {
  const url = getDatabaseUrl("TEST_DATABASE_URL");
  assertTestDatabase(url);
  return createDb(url, { onnotice: () => {} });
}

/** Empties every table, keeping the schema. */
export async function truncateAll(db: ReturnType<typeof connectTestDb>["db"]) {
  await db.execute(
    sql`truncate rate_limits, email_outbox, booking_events, bookings, enquiry_status_changes, enquiries, orders, order_items, order_moves, guest_notes, guest_profile_tags, guest_profiles, service_times, dining_tables, locations, staff, staff_sessions, staff_accounts, auth_verifications, guests, guest_sessions, guest_accounts, guest_verifications restart identity cascade`,
  );
}
