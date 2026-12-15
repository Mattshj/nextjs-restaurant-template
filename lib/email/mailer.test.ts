import { describe, expect, it, vi } from "vitest";

import { createLogMailer, createMemoryMailer, getMailer } from "./mailer";

const message = {
  to: "alex@example.com",
  subject: "Booked",
  text: "Your table is booked.",
  idempotencyKey: "8d3b5c1e-4b8f-4c39-9c51-2f8f6b0a7e21",
};

describe("mailers", () => {
  it("the log mailer prints the whole email", async () => {
    const log = vi.fn();
    await createLogMailer(log).send(message);

    expect(log).toHaveBeenCalledWith(
      [
        `--- Email ${message.idempotencyKey} ---`,
        "To: alex@example.com",
        "Subject: Booked",
        "",
        "Your table is booked.",
      ].join("\n"),
    );
  });

  it("the memory mailer keeps what it sends, and can be made to fail", async () => {
    const mailer = createMemoryMailer();
    await mailer.send(message);
    mailer.failWith = new Error("Provider down");

    await expect(mailer.send(message)).rejects.toThrow("Provider down");
    expect(mailer.sent).toEqual([message]);
  });

  it("picks the mailer named by MAILER, and refuses unknown ones", () => {
    expect(getMailer({})).toBeDefined();
    expect(getMailer({ MAILER: "log" })).toBeDefined();
    expect(() => getMailer({ MAILER: "carrier-pigeon" })).toThrow(
      'MAILER must be "log" or "resend" (got "carrier-pigeon").',
    );
  });

  it("needs a key and a sender before it uses Resend", () => {
    const settings = {
      MAILER: "resend",
      RESEND_API_KEY: "re_test",
      EMAIL_FROM: "Hearthwick <bookings@hearthwick.example>",
    };

    expect(getMailer(settings)).toBeDefined();
    for (const missing of ["RESEND_API_KEY", "EMAIL_FROM"]) {
      expect(() => getMailer({ ...settings, [missing]: "" })).toThrow(
        "MAILER=resend needs RESEND_API_KEY and EMAIL_FROM.",
      );
    }
  });
});
