import { asc, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { connectTestDb, truncateAll } from "@/tests/integration/db";

import {
  authVerifications,
  bookings,
  diningTables,
  emailOutbox,
  guestSessions,
  guestVerifications,
  guests,
  rateLimits,
  staff,
  staffSessions,
  type NewBooking,
} from "./schema";
import { seed } from "./seed";
import {
  EMAIL_KEEP_DAYS,
  HOLD_KEEP_MINUTES,
  RATE_LIMIT_KEEP_HOURS,
  sweep,
} from "./sweep";

const { db, close } = connectTestDb();

const NOW = new Date("2026-12-04T17:00:00Z");
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000);
const minutesAhead = (minutes: number) => minutesAgo(-minutes);

let table: { id: string; locationId: string };
let day = 0;

/** A booking on its own day, so none overlap. */
function booking(values: Partial<NewBooking>): NewBooking {
  day++;
  return {
    locationId: table.locationId,
    tableId: table.id,
    serviceDate: `2026-12-${String(day).padStart(2, "0")}`,
    startTime: "19:00",
    endTime: "21:00",
    partySize: 2,
    status: "held",
    ...values,
  };
}

beforeEach(async () => {
  await truncateAll(db);
  await seed(db);
  [table] = await db.select().from(diningTables).limit(1);
  day = 0;
});

afterAll(async () => {
  await close();
});

describe("sweep", () => {
  it("deletes holds that expired before the cutoff, and nothing else", async () => {
    await db.insert(bookings).values([
      booking({
        holderKey: "old",
        holdExpiresAt: minutesAgo(HOLD_KEEP_MINUTES + 1),
      }),
      booking({
        holderKey: "recent",
        holdExpiresAt: minutesAgo(HOLD_KEEP_MINUTES - 1),
      }),
      booking({ holderKey: "live", holdExpiresAt: minutesAhead(5) }),
      booking({
        status: "confirmed",
        guestName: "Alex Doe",
        reference: "7K3Q9P",
        confirmedAt: minutesAgo(10_000),
      }),
      booking({
        status: "cancelled",
        guestName: "Sam Roe",
        reference: "8M4R2T",
        confirmedAt: minutesAgo(10_000),
        cancelledAt: minutesAgo(9_000),
      }),
    ]);

    const swept = await sweep(db, { now: NOW });

    expect(swept.holds).toBe(1);
    const left = await db
      .select({ status: bookings.status, holderKey: bookings.holderKey })
      .from(bookings)
      .orderBy(asc(bookings.serviceDate));
    expect(left).toEqual([
      { status: "held", holderKey: "recent" },
      { status: "held", holderKey: "live" },
      { status: "confirmed", holderKey: null },
      { status: "cancelled", holderKey: null },
    ]);
  });

  it("deletes rate-limit rows whose window started before the cutoff", async () => {
    const keep = RATE_LIMIT_KEEP_HOURS * 60;
    await db.insert(rateLimits).values([
      { key: "hold:old", windowStartedAt: minutesAgo(keep + 1), attempts: 3 },
      {
        key: "hold:recent",
        windowStartedAt: minutesAgo(keep - 1),
        attempts: 3,
      },
    ]);

    const swept = await sweep(db, { now: NOW });

    expect(swept.rateLimits).toBe(1);
    expect(await db.select({ key: rateLimits.key }).from(rateLimits)).toEqual([
      { key: "hold:recent" },
    ]);
  });

  it("deletes old sent and failed emails, never pending ones", async () => {
    const old = minutesAgo(EMAIL_KEEP_DAYS * 24 * 60 + 1);
    const recent = minutesAgo(EMAIL_KEEP_DAYS * 24 * 60 - 1);
    const email = (
      recipient: string,
      status: "pending" | "sent" | "failed",
      createdAt: Date,
    ) => ({
      kind: "account_exists" as const,
      recipient,
      details: { name: "Alex Doe", url: null },
      status,
      createdAt,
      sentAt: status === "sent" ? createdAt : null,
    });
    await db
      .insert(emailOutbox)
      .values([
        email("old-sent@example.com", "sent", old),
        email("old-failed@example.com", "failed", old),
        email("old-pending@example.com", "pending", old),
        email("recent-sent@example.com", "sent", recent),
      ]);

    const swept = await sweep(db, { now: NOW });

    expect(swept.emails).toBe(2);
    const left = await db
      .select({ recipient: emailOutbox.recipient })
      .from(emailOutbox)
      .orderBy(asc(emailOutbox.recipient));
    expect(left).toEqual([
      { recipient: "old-pending@example.com" },
      { recipient: "recent-sent@example.com" },
    ]);
  });

  it("deletes expired sessions and verification tokens", async () => {
    const [member] = await db
      .insert(staff)
      .values({ name: "Host", email: "host@example.com" })
      .returning();
    const [guest] = await db
      .insert(guests)
      .values({ name: "Alex Doe", email: "alex@example.com" })
      .returning();
    await db.insert(staffSessions).values([
      { token: "staff-expired", userId: member.id, expiresAt: minutesAgo(1) },
      { token: "staff-live", userId: member.id, expiresAt: minutesAhead(60) },
    ]);
    await db.insert(guestSessions).values([
      { token: "guest-expired", userId: guest.id, expiresAt: minutesAgo(1) },
      { token: "guest-live", userId: guest.id, expiresAt: minutesAhead(60) },
    ]);
    await db.insert(authVerifications).values([
      { identifier: "staff-expired", value: "x", expiresAt: minutesAgo(1) },
      { identifier: "staff-live", value: "x", expiresAt: minutesAhead(30) },
    ]);
    await db.insert(guestVerifications).values([
      { identifier: "guest-expired", value: "x", expiresAt: minutesAgo(1) },
      { identifier: "guest-live", value: "x", expiresAt: minutesAhead(30) },
    ]);

    const swept = await sweep(db, { now: NOW });

    expect(swept).toMatchObject({ sessions: 2, verifications: 2 });
    expect(
      await db.select({ token: staffSessions.token }).from(staffSessions),
    ).toEqual([{ token: "staff-live" }]);
    expect(
      await db.select({ token: guestSessions.token }).from(guestSessions),
    ).toEqual([{ token: "guest-live" }]);
    expect(
      await db
        .select({ identifier: authVerifications.identifier })
        .from(authVerifications),
    ).toEqual([{ identifier: "staff-live" }]);
    expect(
      await db
        .select({ identifier: guestVerifications.identifier })
        .from(guestVerifications),
    ).toEqual([{ identifier: "guest-live" }]);
    // The accounts themselves stay.
    expect(await db.select().from(staff)).toHaveLength(1);
    expect(await db.select().from(guests)).toHaveLength(1);
  });

  it("works through more rows than one batch", async () => {
    await db.insert(rateLimits).values(
      Array.from({ length: 7 }, (_, i) => ({
        key: `hold:${i}`,
        windowStartedAt: minutesAgo(RATE_LIMIT_KEEP_HOURS * 60 + 1),
        attempts: 1,
      })),
    );

    const swept = await sweep(db, { now: NOW, batchSize: 3 });

    expect(swept.rateLimits).toBe(7);
    expect(await db.select().from(rateLimits)).toHaveLength(0);
  });

  it("skips rows a request has locked, and gets them next time", async () => {
    await db.insert(rateLimits).values([
      {
        key: "hold:locked",
        windowStartedAt: minutesAgo(RATE_LIMIT_KEEP_HOURS * 60 + 1),
        attempts: 1,
      },
      {
        key: "hold:free",
        windowStartedAt: minutesAgo(RATE_LIMIT_KEEP_HOURS * 60 + 1),
        attempts: 1,
      },
    ]);

    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const request = db.transaction(async (tx) => {
      await tx.execute(
        sql`select 1 from rate_limits where key = 'hold:locked' for update`,
      );
      locked();
      await released;
    });
    await isLocked;

    const first = await sweep(db, { now: NOW });
    release();
    await request;
    const second = await sweep(db, { now: NOW });

    expect(first.rateLimits).toBe(1);
    expect(second.rateLimits).toBe(1);
    expect(await db.select().from(rateLimits)).toHaveLength(0);
  });
});
