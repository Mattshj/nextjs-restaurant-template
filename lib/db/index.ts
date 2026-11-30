import "server-only";

import { createDb, getDatabaseUrl, type Database } from "./client";

declare global {
  // Survives module reloads in development, so each edit doesn't open
  // another connection pool.
  var hearthwickDb: Database | undefined;
}

/**
 * The app's shared database client, created on first use. Scripts and
 * tests create their own with `createDb` instead.
 *
 * @throws if `DATABASE_URL` is not set.
 */
export function getDb(): Database {
  globalThis.hearthwickDb ??= createDb(getDatabaseUrl()).db;
  return globalThis.hearthwickDb;
}
