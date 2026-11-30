/**
 * Loads development data (locations, tables, service times) into the
 * database in DATABASE_URL. Safe to run more than once.
 *
 * Usage: `pnpm db:seed`
 */
import { createDb, getDatabaseUrl } from "@/lib/db/client";
import { seed } from "@/lib/db/seed";

const { db, close } = createDb(getDatabaseUrl());

try {
  await seed(db);
  console.log("Seed data loaded.");
} finally {
  await close();
}
