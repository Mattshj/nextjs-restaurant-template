import { describe, expect, it, vi } from "vitest";

import { EMAIL_LEASE_SECONDS } from "@/lib/db/outbox";

import { createResendMailer, RESEND_TIMEOUT_MS } from "./resend";

const message = {
  to: "alex@example.com",
  subject: "Booked",
  text: "Your table is booked.",
  idempotencyKey: "8d3b5c1e-4b8f-4c39-9c51-2f8f6b0a7e21",
};
const options = {
  apiKey: "re_test",
  from: "Hearthwick <bookings@hearthwick.example>",
};

function respondWith(response: Response) {
  return vi.fn<typeof fetch>(async () => response);
}

describe("createResendMailer", () => {
  it("posts the email with its idempotency key", async () => {
    const fetchFn = respondWith(Response.json({ id: "email-1" }));

    await createResendMailer(options, fetchFn).send(message);

    const [url, request] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(request).toMatchObject({
      method: "POST",
      headers: {
        Authorization: "Bearer re_test",
        "Idempotency-Key": message.idempotencyKey,
      },
    });
    expect(JSON.parse(String(request?.body))).toEqual({
      from: options.from,
      to: "alex@example.com",
      subject: "Booked",
      text: "Your table is booked.",
    });
  });

  it("fails with Resend's reason, but never the recipient or the key", async () => {
    const fetchFn = respondWith(
      Response.json(
        { name: "validation_error", message: "Can't send to alex@example.com" },
        { status: 422 },
      ),
    );

    const error = await createResendMailer(options, fetchFn)
      .send(message)
      .catch((reason: Error) => reason);

    expect(String(error)).toBe(
      "Error: Resend refused the email (422 validation_error).",
    );
  });

  it("fails on an error that isn't JSON, e.g. from a proxy", async () => {
    const fetchFn = respondWith(
      new Response("<h1>Bad gateway</h1>", { status: 502 }),
    );

    await expect(
      createResendMailer(options, fetchFn).send(message),
    ).rejects.toThrow("502 unknown error");
  });

  it("gives up on a request before the worker's lease on the email ends", () => {
    expect(RESEND_TIMEOUT_MS).toBeLessThan(EMAIL_LEASE_SECONDS * 1000);
  });
});
