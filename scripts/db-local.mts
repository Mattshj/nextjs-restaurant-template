/**
 * Runs PostgreSQL 16 from `node_modules` for local development, so the
 * whole site works without installing a database: creates the app and test
 * databases, applies migrations, loads the seed data, and writes
 * `.env.local` if there isn't one. Data is kept in `.local-db/`; delete
 * that folder to start again. Safe to run more than once.
 *
 * Usage: `pnpm db:local`, left running beside `pnpm dev`
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import EmbeddedPostgres from "embedded-postgres";
import postgres from "postgres";

import { createDb } from "@/lib/db/client";
import { LOCAL_DB, localDatabaseUrl, localEnvFile } from "@/lib/db/local";
import { seed } from "@/lib/db/seed";

const databaseDir = path.resolve(".local-db");
const url = localDatabaseUrl(LOCAL_DB.database);

const serverLog: string[] = [];
const server = new EmbeddedPostgres({
  databaseDir,
  port: LOCAL_DB.port,
  user: LOCAL_DB.user,
  password: LOCAL_DB.password,
  persistent: true,
  // Windows would otherwise pick a legacy encoding that can't store every name.
  initdbFlags: ["--encoding=UTF8"],
  autoRehydrateSymlinks: true,
  // Kept back, and printed only if the server doesn't start.
  onLog: (message) => void serverLog.push(String(message)),
  onError: (error) => void serverLog.push(String(error)),
});

if (await isRunning()) {
  console.log(
    `The local database is already running on port ${LOCAL_DB.port}.`,
  );
} else if (await start()) {
  console.log(`Local database ready on port ${LOCAL_DB.port}.`);
  console.log("Leave this running beside `pnpm dev`. Press Ctrl+C to stop it.");
} else {
  process.exitCode = 1;
}

/** Starts the server and prepares its databases; false if either fails. */
async function start() {
  try {
    if (!existsSync(path.join(databaseDir, "PG_VERSION"))) {
      console.log("Creating the local database in .local-db/ …");
      await server.initialise();
    }
    await server.start();
  } catch (error) {
    console.error(serverLog.join("").trim());
    console.error("The local database didn't start.", error ?? "");
    return false;
  }

  try {
    await createMissingDatabases();
    const { db, close } = createDb(url, { onnotice: () => {} });
    try {
      await migrate(db, { migrationsFolder: "drizzle" });
      await seed(db);
    } finally {
      await close();
    }
    writeEnvFile();
    return true;
  } catch (error) {
    console.error(error);
    await server.stop();
    return false;
  }
}

/** Whether an earlier `pnpm db:local` is still serving the databases. */
async function isRunning() {
  const sql = postgres(localDatabaseUrl("postgres"), {
    max: 1,
    connect_timeout: 2,
  });
  try {
    await sql`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.end();
  }
}

async function createMissingDatabases() {
  const sql = postgres(localDatabaseUrl("postgres"), { max: 1 });
  try {
    for (const name of [LOCAL_DB.database, LOCAL_DB.testDatabase]) {
      const [existing] = await sql`
        select 1 from pg_database where datname = ${name}`;
      if (!existing) await sql`create database ${sql(name)}`;
    }
  } finally {
    await sql.end();
  }
}

/** Writes `.env.local` once; an existing file is the developer's own. */
function writeEnvFile() {
  if (!existsSync(".env.local")) {
    const newSecret = () => randomBytes(32).toString("hex");
    writeFileSync(".env.local", localEnvFile(newSecret));
    console.log("Wrote .env.local.");
    return;
  }
  const current = parseEnv(readFileSync(".env.local", "utf8"));
  if (current.DATABASE_URL !== url) {
    console.warn(
      `.env.local doesn't use this database. To use it, set:\nDATABASE_URL=${url}`,
    );
  }
}
