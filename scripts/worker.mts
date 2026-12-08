/**
 * The background worker: sends the emails booking changes queue in the
 * outbox (lib/db/outbox.ts), off the request path, so a slow or failing
 * provider never makes a guest wait.
 *
 * Usage:
 *   pnpm worker          run until stopped (Ctrl+C, or SIGTERM from a host)
 *   pnpm worker --once   send what's due now and exit, e.g. from a cron job
 *
 * Several workers can run at once: each due email goes to one of them.
 * Reads DATABASE_URL, SITE_URL (for links in emails) and MAILER (`log`,
 * the default, prints emails instead of sending them).
 */
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import { createDb, getDatabaseUrl } from "@/lib/db/client";
import { sendDueEmails } from "@/lib/db/outbox";
import { getMailer } from "@/lib/email/mailer";
import { getSiteUrl } from "@/lib/seo";

/** How long to wait when nothing was due, before looking again. */
const IDLE_POLL_MS = 2000;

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

try {
  console.log("Worker started: sending queued emails.");
  while (!stopping.signal.aborted) {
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
