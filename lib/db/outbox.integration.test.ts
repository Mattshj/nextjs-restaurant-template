import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createMemoryMailer } from "@/lib/email/mailer";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { violates } from "./errors";
import {
  EMAIL_LEASE_SECONDS,
  MAX_EMAIL_ATTEMPTS,
  enqueueAccountEmail,
  enqueueBookingEmail,
  sendDueEmails,
} from "./outbox";
import {
  bookings,
  diningTables,
  emailOutbox,
  type AccountEmailKind,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

const siteUrl = new URL("https://hearthwick.example");
const T0 = new Date("2026-12-04T17:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

let bookingId: string;

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  const [table] = await db.select().from(diningTables).limit(1);
  [{ id: bookingId }] = await db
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
      confirmedAt: T0,
    })
    .returning({ id: bookings.id });
});

afterAll(async () => {
  await close();
});

beforeEach(async () => {
  await db.delete(emailOutbox);
});

const bookingDetails = {
  reference: "7K3Q9P",
  guestName: "Alex Doe",
  locationId: "downtown",
  date: "2026-12-04",
  time: "19:00",
  partySize: 2,
};
const verifyUrl = "https://hearthwick.example/verify-email?token=verify-me";
const resetUrl = "https://hearthwick.example/reset-password?token=reset-me";

const CHECK_VIOLATION = "23514";
const breaksBookingKindCheck = (error: unknown) =>
  violates(error, CHECK_VIOLATION, "email_outbox_booking_kind");

/** Queues `count` confirmation emails, due at `due`. */
async function queue(count = 1, due = T0) {
  for (let i = 0; i < count; i++) {
    await enqueueBookingEmail(db, {
      kind: "booking_confirmed",
      bookingId,
      recipient: `guest${i}@example.com`,
      details: bookingDetails,
    });
  }
  await db.update(emailOutbox).set({ nextAttemptAt: due });
}

async function rows() {
  return db.select().from(emailOutbox).orderBy(asc(emailOutbox.recipient));
}

describe("sendDueEmails", () => {
  it("sends each due email once and marks it sent", async () => {
    await queue(2);
    const mailer = createMemoryMailer();

    expect(
      await sendDueEmails(db, mailer, { siteUrl, now: () => at(5) }),
    ).toEqual({ sent: 2, retrying: 0, failed: 0 });
    expect(
      await sendDueEmails(db, mailer, { siteUrl, now: () => at(6) }),
    ).toEqual({ sent: 0, retrying: 0, failed: 0 });

    const [first] = await rows();
    expect(mailer.sent.map((email) => email.to).sort()).toEqual([
      "guest0@example.com",
      "guest1@example.com",
    ]);
    expect(mailer.sent[0]).toMatchObject({
      subject: expect.stringMatching(/^Booked: Hearthwick Downtown, /),
      text: expect.stringContaining("HW-7K3Q9P"),
    });
    expect(mailer.sent.map((email) => email.idempotencyKey)).toContain(
      first.id,
    );
    expect(first).toMatchObject({
      status: "sent",
      sentAt: at(5),
      attempts: 1,
      lockedUntil: null,
      lastError: null,
    });
  });

  it("leaves emails that aren't due yet", async () => {
    await queue(1, at(60));
    const mailer = createMemoryMailer();

    await sendDueEmails(db, mailer, { siteUrl, now: () => at(59) });
    expect(mailer.sent).toHaveLength(0);
    await sendDueEmails(db, mailer, { siteUrl, now: () => at(60) });
    expect(mailer.sent).toHaveLength(1);
  });

  it("retries a failed send later, with a growing wait", async () => {
    await queue();
    const mailer = createMemoryMailer();
    mailer.failWith = new Error("Provider down");

    expect(
      await sendDueEmails(db, mailer, { siteUrl, now: () => at(0) }),
    ).toEqual({ sent: 0, retrying: 1, failed: 0 });
    expect((await rows())[0]).toMatchObject({
      status: "pending",
      attempts: 1,
      nextAttemptAt: at(30),
      lockedUntil: null,
      lastError: "Provider down",
    });

    await sendDueEmails(db, mailer, { siteUrl, now: () => at(30) });
    expect((await rows())[0]).toMatchObject({
      attempts: 2,
      nextAttemptAt: at(90),
    });

    mailer.failWith = null;
    await sendDueEmails(db, mailer, { siteUrl, now: () => at(89) });
    expect(mailer.sent).toHaveLength(0);
    await sendDueEmails(db, mailer, { siteUrl, now: () => at(90) });
    expect(mailer.sent).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({
      status: "sent",
      attempts: 3,
      lastError: null,
    });
  });

  it(`gives up after ${MAX_EMAIL_ATTEMPTS} attempts`, async () => {
    await queue();
    const mailer = createMemoryMailer();
    mailer.failWith = new Error("Mailbox does not exist");

    let failed = 0;
    for (let attempt = 1; attempt <= MAX_EMAIL_ATTEMPTS + 2; attempt++) {
      // Far enough ahead that every retry is due.
      const pass = await sendDueEmails(db, mailer, {
        siteUrl,
        now: () => at(attempt * 24 * 60 * 60),
      });
      failed += pass.failed;
    }

    expect(failed).toBe(1);
    expect((await rows())[0]).toMatchObject({
      status: "failed",
      attempts: MAX_EMAIL_ATTEMPTS,
      lastError: "Mailbox does not exist",
      sentAt: null,
    });
  });

  it("keeps only the start of a long error", async () => {
    await queue();
    const mailer = createMemoryMailer();
    mailer.failWith = new Error("x".repeat(2000));

    await sendDueEmails(db, mailer, { siteUrl, now: () => at(0) });

    expect((await rows())[0].lastError).toHaveLength(500);
  });

  it("hands each email to one of several workers running at once", async () => {
    await queue(20);
    const mailer = createMemoryMailer();

    const passes = await Promise.all(
      Array.from({ length: 4 }, () =>
        sendDueEmails(db, mailer, { siteUrl, limit: 5, now: () => at(1) }),
      ),
    );

    expect(passes.reduce((sum, pass) => sum + pass.sent, 0)).toBe(20);
    const recipients = mailer.sent.map((email) => email.to);
    expect(new Set(recipients).size).toBe(20);
    expect(recipients).toHaveLength(20);
  });

  it("takes over an email whose worker died, once its lease runs out", async () => {
    await queue();
    // Another worker claimed it at T0 and never reported back.
    await db
      .update(emailOutbox)
      .set({ lockedUntil: at(EMAIL_LEASE_SECONDS), attempts: 1 });
    const mailer = createMemoryMailer();

    await sendDueEmails(db, mailer, {
      siteUrl,
      now: () => at(EMAIL_LEASE_SECONDS - 1),
    });
    expect(mailer.sent).toHaveLength(0);

    await sendDueEmails(db, mailer, {
      siteUrl,
      now: () => at(EMAIL_LEASE_SECONDS),
    });
    expect(mailer.sent).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("drops a booking's emails with the booking", async () => {
    await queue();
    const [table] = await db.select().from(diningTables).limit(1);
    const [hold] = await db
      .insert(bookings)
      .values({
        locationId: table.locationId,
        tableId: table.id,
        serviceDate: "2026-12-05",
        startTime: "19:00",
        endTime: "21:00",
        partySize: 2,
        status: "held",
        holdExpiresAt: T0,
      })
      .returning({ id: bookings.id });
    await db.update(emailOutbox).set({ bookingId: hold.id });

    await db.delete(bookings).where(eq(bookings.id, hold.id));

    expect(await db.$count(emailOutbox)).toBe(0);
  });
});

describe("email_outbox constraints", () => {
  it("records when an email was sent, and only for sent ones", async () => {
    await queue();

    await expect(
      db.update(emailOutbox).set({ status: "sent" }),
    ).rejects.toThrow();
    await expect(db.update(emailOutbox).set({ sentAt: T0 })).rejects.toThrow();
    await db.update(emailOutbox).set({ status: "sent", sentAt: T0 });
  });

  it("never counts negative attempts", async () => {
    await queue();

    await expect(
      db.update(emailOutbox).set({ attempts: -1 }),
    ).rejects.toThrow();
  });

  it("needs a booking for a booking email", async () => {
    await expect(
      db.insert(emailOutbox).values({
        kind: "booking_confirmed",
        recipient: "guest@example.com",
        details: bookingDetails,
      }),
    ).rejects.toSatisfy(breaksBookingKindCheck);
  });

  it("refuses a booking on an enquiry email", async () => {
    await expect(
      db.insert(emailOutbox).values({
        kind: "enquiry_received",
        bookingId,
        recipient: "guest@example.com",
        details: {
          name: "Alex Doe",
          locationId: "old-town",
          date: "2027-02-12",
          partySize: 24,
        },
      }),
    ).rejects.toSatisfy(breaksBookingKindCheck);
  });

  it("refuses a booking on an account email", async () => {
    await expect(
      db.insert(emailOutbox).values({
        kind: "account_verification",
        bookingId,
        recipient: "guest@example.com",
        details: { name: "Alex Doe", url: verifyUrl },
      }),
    ).rejects.toSatisfy(breaksBookingKindCheck);
  });
});

describe("account emails", () => {
  /** Queues one account email, due at T0. */
  async function queueAccount(
    kind: AccountEmailKind = "account_verification",
    url: string | null = verifyUrl,
  ) {
    await enqueueAccountEmail(db, {
      kind,
      recipient: "guest@example.com",
      details: { name: "Alex Doe", url },
    });
    await db.update(emailOutbox).set({ nextAttemptAt: T0 });
  }

  it("are queued without a booking", async () => {
    await queueAccount();

    expect((await rows())[0]).toMatchObject({
      kind: "account_verification",
      bookingId: null,
      status: "pending",
      details: { name: "Alex Doe", url: verifyUrl },
    });
  });

  it("are sent with their link, which is then removed", async () => {
    await queueAccount();
    const mailer = createMemoryMailer();

    expect(
      await sendDueEmails(db, mailer, { siteUrl, now: () => at(1) }),
    ).toEqual({ sent: 1, retrying: 0, failed: 0 });

    expect(mailer.sent[0]).toMatchObject({
      to: "guest@example.com",
      subject: "Confirm your email for Hearthwick",
      text: expect.stringContaining(verifyUrl),
    });
    expect((await rows())[0]).toMatchObject({
      status: "sent",
      details: { name: "Alex Doe", url: null },
    });
  });

  it("keep their link while a failed send will be retried", async () => {
    await queueAccount("password_reset", resetUrl);
    const mailer = createMemoryMailer();
    mailer.failWith = new Error("Provider down");

    await sendDueEmails(db, mailer, { siteUrl, now: () => at(1) });

    expect((await rows())[0]).toMatchObject({
      status: "pending",
      details: { name: "Alex Doe", url: resetUrl },
    });

    mailer.failWith = null;
    await sendDueEmails(db, mailer, { siteUrl, now: () => at(60) });
    expect(mailer.sent[0].text).toContain(resetUrl);
    expect((await rows())[0].details).toEqual({ name: "Alex Doe", url: null });
  });

  it("lose their link once given up on", async () => {
    await queueAccount("password_reset", resetUrl);
    const mailer = createMemoryMailer();
    mailer.failWith = new Error("Mailbox does not exist");

    for (let attempt = 1; attempt <= MAX_EMAIL_ATTEMPTS; attempt++) {
      await sendDueEmails(db, mailer, {
        siteUrl,
        now: () => at(attempt * 24 * 60 * 60),
      });
    }

    expect((await rows())[0]).toMatchObject({
      status: "failed",
      details: { name: "Alex Doe", url: null },
    });
  });

  it("include the account-exists email, which has no link to remove", async () => {
    await queueAccount("account_exists", null);
    const mailer = createMemoryMailer();

    await sendDueEmails(db, mailer, { siteUrl, now: () => at(1) });

    expect(mailer.sent[0]).toMatchObject({
      subject: "You already have a Hearthwick account",
      text: expect.stringContaining("https://hearthwick.example/sign-in"),
    });
    expect((await rows())[0]).toMatchObject({
      status: "sent",
      details: { name: "Alex Doe", url: null },
    });
  });

  it("leave booking emails' details as they were", async () => {
    await queue();

    await sendDueEmails(db, createMemoryMailer(), {
      siteUrl,
      now: () => at(1),
    });

    expect((await rows())[0]).toMatchObject({
      status: "sent",
      details: bookingDetails,
    });
  });
});
