import { describe, expect, it } from "vitest";

import { renderAccountEmail } from "./account-emails";

const siteUrl = new URL("https://hearthwick.example");

describe("renderAccountEmail", () => {
  it("asks the guest to confirm their email with the link", () => {
    const email = renderAccountEmail(
      "account_verification",
      {
        name: "Alex Doe",
        url: "https://hearthwick.example/verify-email?token=abc123",
      },
      siteUrl,
    );

    expect(email.subject).toBe("Confirm your email for Hearthwick");
    expect(email.text).toBe(
      [
        "Hi Alex Doe,",
        "",
        "Confirm your email address to finish creating your Hearthwick account:",
        "",
        "https://hearthwick.example/verify-email?token=abc123",
        "",
        "The link works for 1 hour. If you didn't create an account, you can ignore this email.",
        "",
        "Hearthwick",
        "",
      ].join("\n"),
    );
  });

  it("tells someone signing up again that they already have an account", () => {
    const email = renderAccountEmail(
      "account_exists",
      { name: "Alex Doe", url: null },
      siteUrl,
    );

    expect(email.subject).toBe("You already have a Hearthwick account");
    expect(email.text).toBe(
      [
        "Hi Alex Doe,",
        "",
        "Someone tried to create a Hearthwick account with this email address, but you already have one.",
        "",
        "To sign in, go to https://hearthwick.example/sign-in",
        "Forgot your password? Reset it at https://hearthwick.example/forgot-password",
        "",
        "If this wasn't you, you can ignore this email: nothing has changed.",
        "",
        "Hearthwick",
        "",
      ].join("\n"),
    );
  });

  it("sends the link to reset a password", () => {
    const email = renderAccountEmail(
      "password_reset",
      {
        name: "Alex Doe",
        url: "https://hearthwick.example/reset-password?token=xyz789",
      },
      siteUrl,
    );

    expect(email.subject).toBe("Reset your Hearthwick password");
    expect(email.text).toBe(
      [
        "Hi Alex Doe,",
        "",
        "To choose a new password for your Hearthwick account, go to:",
        "",
        "https://hearthwick.example/reset-password?token=xyz789",
        "",
        "The link works for 30 minutes. If you didn't ask to reset your password, you can ignore this email: it stays the same.",
        "",
        "Hearthwick",
        "",
      ].join("\n"),
    );
  });

  it("keeps links under a site that lives in a sub-path", () => {
    const email = renderAccountEmail(
      "account_exists",
      { name: "Alex Doe", url: null },
      new URL("https://example.com/hearthwick"),
    );

    expect(email.text).toContain("https://example.com/hearthwick/sign-in");
    expect(email.text).toContain(
      "https://example.com/hearthwick/forgot-password",
    );
  });

  it.each(["account_verification", "password_reset"] as const)(
    "refuses to render %s once its link has been removed",
    (kind) => {
      expect(() =>
        renderAccountEmail(kind, { name: "Alex Doe", url: null }, siteUrl),
      ).toThrow(`The ${kind} email has no link.`);
    },
  );
});
