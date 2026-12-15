/**
 * Settings for the PostgreSQL that `pnpm db:local` runs
 * (scripts/db-local.mts). It only listens on this machine and holds
 * made-up data, so its password is no secret.
 */
export const LOCAL_DB = {
  /** Not 5432, so it never clashes with an installed PostgreSQL. */
  port: 5433,
  user: "hearthwick",
  password: "hearthwick",
  database: "hearthwick",
  testDatabase: "hearthwick_test",
} as const;

/** Connection string for one of the local server's databases. */
export function localDatabaseUrl(database: string) {
  const { user, password, port } = LOCAL_DB;
  return `postgres://${user}:${password}@localhost:${port}/${database}`;
}

/**
 * A `.env.local` that points the site at the local server.
 *
 * @param newSecret - returns a fresh random string on each call.
 */
export function localEnvFile(newSecret: () => string) {
  return [
    "# Written by `pnpm db:local`. See .env.example for every setting.",
    "SITE_URL=http://localhost:3000",
    `DATABASE_URL=${localDatabaseUrl(LOCAL_DB.database)}`,
    `TEST_DATABASE_URL=${localDatabaseUrl(LOCAL_DB.testDatabase)}`,
    `CLIENT_KEY_SECRET=${newSecret()}`,
    `BETTER_AUTH_SECRET=${newSecret()}`,
    "",
  ].join("\n");
}
