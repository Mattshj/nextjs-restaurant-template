import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

/**
 * Reads the connection string for the given variable.
 *
 * @throws if the variable is missing, so a misconfigured environment fails
 *   at start-up instead of on the first query.
 */
export function getDatabaseUrl(
  name: "DATABASE_URL" | "TEST_DATABASE_URL" = "DATABASE_URL",
) {
  const url = process.env[name];
  if (!url) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill it in.`,
    );
  }
  return url;
}

/**
 * Creates a Drizzle client with the schema attached, plus a `close` function
 * for scripts and tests that must end the connection pool.
 *
 * @param url - PostgreSQL connection string.
 * @param options - postgres.js options, e.g. `onnotice` to silence notices.
 */
export function createDb(
  url: string,
  options: postgres.Options<Record<string, postgres.PostgresType>> = {},
) {
  const client = postgres(url, { max: 10, ...options });
  const db = drizzle({ client, schema });
  return { db, close: () => client.end() };
}

export type Database = ReturnType<typeof createDb>["db"];
