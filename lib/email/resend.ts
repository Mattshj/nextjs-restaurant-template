import type { Mailer } from "./mailer";

const RESEND_EMAILS_URL = "https://api.resend.com/emails";

/**
 * Well inside the worker's lease on an email (EMAIL_LEASE_SECONDS), so a
 * hanging request is given up before another worker may take the email.
 */
export const RESEND_TIMEOUT_MS = 15_000;

/**
 * Sends email through Resend's HTTP API (https://resend.com/docs). One
 * request is all the worker needs, so there's no SDK.
 *
 * Resend remembers an idempotency key for 24 hours, longer than the outbox
 * keeps retrying, so a retried email arrives once.
 *
 * @param options.from - e.g. `Hearthwick <bookings@example.com>`, at a
 *   domain verified with Resend.
 */
export function createResendMailer(
  { apiKey, from }: { apiKey: string; from: string },
  fetchFn: typeof fetch = fetch,
): Mailer {
  return {
    async send({ to, subject, text, idempotencyKey }) {
      const response = await fetchFn(RESEND_EMAILS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ from, to, subject, text }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(
          `Resend refused the email (${response.status} ${await errorName(response)}).`,
        );
      }
    },
  };
}

/**
 * Resend's name for an error, e.g. `validation_error`. Its message is left
 * out: it can quote the recipient, and the outbox keeps errors (`last_error`).
 */
async function errorName(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (
    typeof body === "object" &&
    body !== null &&
    "name" in body &&
    typeof body.name === "string"
  ) {
    return body.name;
  }
  return "unknown error";
}
