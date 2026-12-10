/** An email ready to hand to a provider. */
export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  /**
   * Stays the same when the same email is retried, so a provider that
   * supports idempotency keys sends it once even if we ask twice.
   */
  idempotencyKey: string;
};

/** What an email says: its subject and plain-text body. */
export type EmailContent = Pick<EmailMessage, "subject" | "text">;

/**
 * Sends email. The worker only knows this interface, so a provider (or a
 * test double) can be swapped in without touching the outbox.
 */
export type Mailer = {
  /** @throws if the provider refuses or can't be reached; the outbox retries. */
  send(message: EmailMessage): Promise<void>;
};

/**
 * Writes each email to the console instead of sending it: for local
 * development, until a real provider is configured.
 */
export function createLogMailer(
  log: (line: string) => void = console.log,
): Mailer {
  return {
    async send(message) {
      log(
        [
          `--- Email ${message.idempotencyKey} ---`,
          `To: ${message.to}`,
          `Subject: ${message.subject}`,
          "",
          message.text,
        ].join("\n"),
      );
    },
  };
}

/** A mailer that keeps what it sends, for tests. */
export type MemoryMailer = Mailer & {
  sent: EmailMessage[];
  /** Makes every send fail with this error until it's set back to `null`. */
  failWith: Error | null;
};

export function createMemoryMailer(): MemoryMailer {
  const mailer: MemoryMailer = {
    sent: [],
    failWith: null,
    async send(message) {
      if (mailer.failWith) throw mailer.failWith;
      mailer.sent.push(message);
    },
  };
  return mailer;
}

/**
 * The mailer named by `MAILER`. Only `log` exists until a provider is
 * chosen.
 *
 * @throws if `MAILER` names anything else.
 */
export function getMailer(name: string = process.env.MAILER ?? "log"): Mailer {
  if (name === "log") return createLogMailer();
  throw new Error(`MAILER must be "log" (got "${name}").`);
}
