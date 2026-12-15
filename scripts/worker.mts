/**
 * The background worker, off the request path:
 * - sends the emails booking changes and guest accounts queue in the
 *   outbox (lib/db/outbox.ts), so a slow or failing provider never makes
 *   a guest wait;
 * - queues a reminder the day before each booking (lib/db/reminders.ts);
 * - sweeps rows nothing reads any more (lib/db/sweep.ts): old expired
 *   holds, stale rate-limit windows, old sent emails, expired sessions.
 *
 * Usage:
 *   pnpm worker          run until stopped (Ctrl+C, or SIGTERM from a host)
 *   pnpm worker --once   sweep, queue reminders, send what's due and exit,
 *                        e.g. from a cron job
 *
 * Several workers can run at once: each due email goes to one of them,
 * and sweeps skip rows another worker or a request is using.
 * Reads DATABASE_URL, SITE_URL (for links in emails) and MAILER (`log`,
 * the default, prints emails; `resend` sends them, with RESEND_API_KEY and
 * EMAIL_FROM).
 */
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import { createDb, getDatabaseUrl } from "@/lib/db/client";
import { sendDueEmails } from "@/lib/db/outbox";
import { queueDueReminders } from "@/lib/db/reminders";
import { sweep } from "@/lib/db/sweep";
import { getMailer } from "@/lib/email/mailer";
import { getSiteUrl } from "@/lib/seo";

/** How long to wait when nothing was due, before looking again. */
const IDLE_POLL_MS = 2000;

/** How often to sweep. Nothing depends on it, so it needn't be often. */
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

/** How often to look for bookings due a reminder. */
const REMINDER_INTERVAL_MS = 60 * 1000;

const { values } = parseArgs({ options: { once: { type: "boolean" } } });

const { db, close } = createDb(getDatabaseUrl());
const mailer = getMailer();
const siteUrl = getSiteUrl();

// Finish the email in hand, then stop: a hard stop mid-send would leave
// the email to be sent again once its lease runs out.
const stopping = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => stopping.abort());
}

/** Queues reminders, and logs how many, if any. */
async function remindAndLog() {
  const queued = await queueDueReminders(db);
  if (queued > 0) console.log(`Reminders: ${queued} queued.`);
}

/** Sweeps, and logs what went, if anything. */
async function sweepAndLog() {
  const swept = await sweep(db);
  const parts = Object.entries(swept)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${count} ${kind}`);
  if (parts.length > 0) console.log(`Swept: ${parts.join(", ")}.`);
}

try {
  console.log(
    "Worker started: sending queued emails, queueing reminders and sweeping old rows.",
  );
  await sweepAndLog();
  await remindAndLog();
  let lastSweep = Date.now();
  let lastReminders = Date.now();
  while (!stopping.signal.aborted) {
    if (Date.now() - lastSweep >= SWEEP_INTERVAL_MS) {
      await sweepAndLog();
      lastSweep = Date.now();
    }
    if (Date.now() - lastReminders >= REMINDER_INTERVAL_MS) {
      await remindAndLog();
      lastReminders = Date.now();
    }
    const pass = await sendDueEmails(db, mailer, { siteUrl });
    const handled = pass.sent + pass.retrying + pass.failed;
    if (handled > 0) {
      console.log(
        `Emails: ${pass.sent} sent, ${pass.retrying} to retry, ${pass.failed} given up.`,
      );
    }
    if (values.once && handled === 0) break;
    // A full batch means there may be more waiting: go again at once.
    if (handled === 0) {
      await sleep(IDLE_POLL_MS, undefined, { signal: stopping.signal }).catch(
        () => {},
      );
    }
  }
} finally {
  await close();
  console.log("Worker stopped.");
}
