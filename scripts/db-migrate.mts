/**
 * Applies pending migrations from `drizzle/` to the database in
 * DATABASE_URL (or TEST_DATABASE_URL with `--test`).
 *
 * Usage: `pnpm db:migrate` / `pnpm db:migrate --test`
 */
import { migrate } from "drizzle-orm/postgres-js/migrator";

import { createDb, getDatabaseUrl } from "@/lib/db/client";

const target = process.argv.includes("--test")
  ? "TEST_DATABASE_URL"
  : "DATABASE_URL";
const { db, close } = createDb(getDatabaseUrl(target));

try {
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log(`Migrations applied (${target}).`);
} finally {
  await close();
}
