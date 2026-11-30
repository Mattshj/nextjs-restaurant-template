import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";

import { connectTestDb } from "./db";

/**
 * Rebuilds the test database from the committed migrations before the
 * integration suite runs, so tests always see the schema a deploy would.
 */
export default async function setup() {
  const { db, close } = connectTestDb();
  try {
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`drop schema if exists public cascade`);
    await db.execute(sql`create schema public`);
    await migrate(db, { migrationsFolder: "drizzle" });
  } finally {
    await close();
  }
}
