import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, describe, expect, it } from "vitest";

import { connectTestDb } from "@/tests/integration/db";

import { bookings, diningTables, emailOutbox } from "./schema";
import { seed } from "./seed";

/*
 * Migrations that change existing data are tested from the schema before
 * them: the database is rebuilt up to the previous migration, given rows,
 * then migrated the rest of the way. Integration files run one at a time,
 * and the full schema is rebuilt afterwards for the files that follow.
 */

const { db, close } = connectTestDb();
const MIGRATIONS = "drizzle";

type Journal = { entries: { tag: string }[] };

/** Drops everything, as the global setup does before migrating. */
async function emptyDatabase() {
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`create schema public`);
}

/** Migrates an empty database up to, but not including, migration `tag`. */
async function migrateUpTo(tag: string) {
  const journal: Journal = JSON.parse(
    fs.readFileSync(path.join(MIGRATIONS, "meta", "_journal.json"), "utf8"),
  );
  const stop = journal.entries.findIndex((entry) => entry.tag === tag);
  expect(stop, `migration ${tag}`).toBeGreaterThan(0);
  const entries = journal.entries.slice(0, stop);

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "hw-migrations-"));
  try {
    fs.mkdirSync(path.join(folder, "meta"));
    fs.writeFileSync(
      path.join(folder, "meta", "_journal.json"),
      JSON.stringify({ ...journal, entries }),
    );
    for (const entry of entries) {
      fs.copyFileSync(
        path.join(MIGRATIONS, `${entry.tag}.sql`),
        path.join(folder, `${entry.tag}.sql`),
      );
    }
    await emptyDatabase();
    await migrate(db, { migrationsFolder: folder });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

afterAll(async () => {
  try {
    await emptyDatabase();
    await migrate(db, { migrationsFolder: MIGRATIONS });
  } finally {
    await close();
  }
});

describe("0011_email_templates", () => {
  it("keeps the booking emails already queued", async () => {
    await migrateUpTo("0011_email_templates");
    // Locations and tables have the same shape before and after.
    await seed(db);
    const [table] = await db.select().from(diningTables).limit(1);
    const [{ id: bookingId }] = await db
      .insert(bookings)
      .values({
        locationId: table.locationId,
        tableId: table.id,
        serviceDate: "2026-12-04",
        startTime: "19:00",
        endTime: "21:00",
        partySize: 2,
        status: "confirmed",
        guestName: "Alex Doe",
        reference: "7K3Q9P",
        confirmedAt: new Date("2026-12-04T17:00:00Z"),
      })
      .returning({ id: bookings.id });
    const details = {
      reference: "7K3Q9P",
      guestName: "Alex Doe",
      locationId: table.locationId,
      date: "2026-12-04",
      time: "19:00",
      partySize: 2,
    };
    // Written as SQL: the table's Drizzle definition is the new one.
    for (const kind of ["booking_confirmed", "booking_cancelled"]) {
      await db.execute(sql`
        insert into email_outbox (kind, booking_id, recipient, details)
        values (${kind}, ${bookingId}, 'guest@example.com',
                ${JSON.stringify(details)}::jsonb)
      `);
    }

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const emails = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.bookingId, bookingId))
      .orderBy(emailOutbox.kind);
    expect(emails).toMatchObject([
      { kind: "booking_confirmed", status: "pending", details },
      { kind: "booking_cancelled", status: "pending", details },
    ]);
    const oldType = await db.execute(
      sql`select 1 from pg_type where typname = 'email_kind'`,
    );
    expect(oldType).toHaveLength(0);
  });
});

describe("0024_pickup_orders", () => {
  it("keeps the emails already queued, and one reminder per booking time", async () => {
    await migrateUpTo("0023_release_email_kind");
    await db.execute(sql`
      insert into email_outbox (kind, recipient, details)
      values ('account_exists', 'guest@example.com',
              '{"name": "Alex Doe", "url": null}'::jsonb)
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    expect(await db.select().from(emailOutbox)).toMatchObject([
      { kind: "account_exists", orderId: null, status: "pending" },
    ]);
    // 0023 dropped these so the column could change type.
    const [{ rules }] = await db.execute<{ rules: number }>(sql`
      select (select count(*) from pg_indexes
                where indexname = 'email_outbox_reminder_once')::int
           + (select count(*) from pg_constraint
                where conname = 'email_outbox_booking_kind')::int as rules
    `);
    expect(rules).toBe(2);
    const oldType = await db.execute(
      sql`select 1 from pg_type where typname = 'outbox_email_kind'`,
    );
    expect(oldType).toHaveLength(0);
  });
});

describe("0027_private_dining_enquiries", () => {
  it("keeps the emails already queued, and puts back the rules it lifts", async () => {
    await migrateUpTo("0026_release_queued_email_kind");
    const details = {
      name: "Alex Doe",
      url: "https://hearthwick.example/verify-email?token=verify-me",
    };
    await db.execute(sql`
      insert into email_outbox (kind, recipient, details)
      values ('account_verification', 'guest@example.com',
              ${JSON.stringify(details)}::jsonb)
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    expect(await db.select().from(emailOutbox)).toMatchObject([
      { kind: "account_verification", status: "pending", details },
    ]);
    // 0026 dropped these so the column could change type.
    const rules = await db.execute(sql`
      select conname as name from pg_constraint
      where conname in ('email_outbox_booking_kind', 'email_outbox_order_kind')
      union all
      select indexname from pg_indexes
      where indexname = 'email_outbox_reminder_once'
    `);
    expect(rules).toHaveLength(3);
    const oldType = await db.execute(
      sql`select 1 from pg_type where typname = 'queued_email_kind'`,
    );
    expect(oldType).toHaveLength(0);
  });
});
