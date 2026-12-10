import { APIError } from "better-auth/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EMAIL_MISSING_MESSAGE,
  INVALID_RESET_LINK_MESSAGE,
  NEW_PASSWORD_LENGTH_MESSAGE,
  PASSWORDS_DIFFER_MESSAGE,
  RESET_LINK_SENT_MESSAGE,
  RESET_REQUEST_MIN_MS,
  TOO_MANY_PASSWORD_RESETS_MESSAGE,
} from "@/lib/accounts/rules";
import { clientKeyFor } from "@/lib/client-key";

import {
  requestPasswordResetAction,
  resetPasswordAction,
} from "./password-actions";

const api = {
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  signInEmail: vi.fn(),
};
vi.mock("@/lib/accounts", () => ({ getGuestAuth: () => ({ api }) }));

const emailForResetToken = vi.fn<() => Promise<string | null>>();
vi.mock("@/lib/accounts/config", () => ({
  emailForResetToken: () => emailForResetToken(),
}));

const resetLimiter = { consume: vi.fn<(key: string) => Promise<boolean>>() };
vi.mock("@/lib/services", () => ({
  getPasswordResetRateLimiter: () => resetLimiter,
}));

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

const SECRET = "test-secret";
const CLIENT_IP = "203.0.113.9";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  requestHeaders = new Headers({ "x-forwarded-for": CLIENT_IP });
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({});
  resetLimiter.consume.mockReset().mockResolvedValue(true);
  emailForResetToken.mockReset().mockResolvedValue("alex@example.com");
});

describe("requestPasswordResetAction", () => {
  const idle = { status: "idle", message: null, email: "" } as const;

  // The action waits out a floor on the clock: fake it.
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Starts a request; `settled` says whether it has answered yet. */
  function start(email: string) {
    const outcome = { settled: false };
    const answer = requestPasswordResetAction(idle, form({ email })).finally(
      () => {
        outcome.settled = true;
      },
    );
    return { answer, outcome };
  }

  /** A request, run until it has answered. */
  async function request(email: string) {
    const { answer } = start(email);
    await vi.runAllTimersAsync();
    return answer;
  }

  it("asks Better Auth for a link, without the request's cookies, and says to check the inbox", async () => {
    expect(await request(" Alex@Example.com ")).toEqual({
      status: "sent",
      message: RESET_LINK_SENT_MESSAGE,
      email: "Alex@Example.com",
    });
    expect(api.requestPasswordReset).toHaveBeenCalledWith({
      body: { email: "alex@example.com" },
    });
    expect(resetLimiter.consume).toHaveBeenCalledWith(
      clientKeyFor(CLIENT_IP, SECRET),
    );
  });

  it("answers the same when Better Auth refuses the address", async () => {
    api.requestPasswordReset.mockRejectedValue(
      new APIError("BAD_REQUEST", { message: "Invalid email" }),
    );

    expect(await request("not-an-email")).toMatchObject({
      status: "sent",
      message: RESET_LINK_SENT_MESSAGE,
    });
  });

  it("takes at least the floor, so the time can't tell who has an account", async () => {
    const { answer, outcome } = start("alex@example.com");

    await vi.advanceTimersByTimeAsync(RESET_REQUEST_MIN_MS - 1);
    expect(outcome.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome.settled).toBe(true);
    expect(await answer).toMatchObject({ status: "sent" });
  });

  it("counts Better Auth's own time towards the floor, without adding to it", async () => {
    // Account or not, the answer comes at the floor while Better Auth is
    // quicker than it...
    api.requestPasswordReset.mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 300)),
    );
    const quick = start("alex@example.com");
    await vi.advanceTimersByTimeAsync(RESET_REQUEST_MIN_MS);
    expect(quick.outcome.settled).toBe(true);

    // ...and as soon as Better Auth is done when it's slower.
    api.requestPasswordReset.mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 700)),
    );
    const slow = start("alex@example.com");
    await vi.advanceTimersByTimeAsync(699);
    expect(slow.outcome.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(slow.outcome.settled).toBe(true);
  });

  it("answers about the form or the limit at once: they reveal nothing", async () => {
    const missing = start(" ");
    await vi.advanceTimersByTimeAsync(0);
    expect(missing.outcome.settled).toBe(true);

    resetLimiter.consume.mockResolvedValue(false);
    const limited = start("alex@example.com");
    await vi.advanceTimersByTimeAsync(0);
    expect(limited.outcome.settled).toBe(true);
  });

  it("asks for an email, without counting it", async () => {
    expect(await request(" ")).toEqual({
      status: "error",
      message: EMAIL_MISSING_MESSAGE,
      email: "",
    });
    expect(resetLimiter.consume).not.toHaveBeenCalled();
  });

  it("sends nothing once the client has asked for too many links", async () => {
    resetLimiter.consume.mockResolvedValue(false);

    expect(await request("alex@example.com")).toMatchObject({
      status: "error",
      message: TOO_MANY_PASSWORD_RESETS_MESSAGE,
    });
    expect(api.requestPasswordReset).not.toHaveBeenCalled();
  });
});

describe("resetPasswordAction", () => {
  const empty = { message: null, linkFailed: false };
  const password = "a brand new password";
  const attempt = form({
    token: "reset-token",
    password,
    confirmPassword: password,
  });

  it("sets the password, signs the token's guest in and goes to the account", async () => {
    await expect(resetPasswordAction(empty, attempt)).rejects.toThrow(
      new Redirect("/account"),
    );

    expect(api.resetPassword).toHaveBeenCalledWith({
      body: { newPassword: password, token: "reset-token" },
    });
    expect(api.signInEmail).toHaveBeenCalledWith({
      body: { email: "alex@example.com", password },
      headers: requestHeaders,
    });
  });

  it.each([
    [
      "a short password",
      { password: "too short", confirmPassword: "too short" },
      NEW_PASSWORD_LENGTH_MESSAGE,
    ],
    [
      "a confirmation that differs",
      { password, confirmPassword: "something else entirely" },
      PASSWORDS_DIFFER_MESSAGE,
    ],
  ])("refuses %s before looking at the token", async (_, fields, message) => {
    expect(
      await resetPasswordAction(
        empty,
        form({ token: "reset-token", ...fields }),
      ),
    ).toEqual({ message, linkFailed: false });
    expect(emailForResetToken).not.toHaveBeenCalled();
    expect(api.resetPassword).not.toHaveBeenCalled();
  });

  it("offers a new link for an expired, used or unknown token", async () => {
    emailForResetToken.mockResolvedValue(null);

    expect(await resetPasswordAction(empty, attempt)).toEqual({
      message: INVALID_RESET_LINK_MESSAGE,
      linkFailed: true,
    });
    expect(api.resetPassword).not.toHaveBeenCalled();
    expect(api.signInEmail).not.toHaveBeenCalled();
  });

  it("gives the same answer without a token, without looking it up", async () => {
    expect(
      await resetPasswordAction(
        empty,
        form({ password, confirmPassword: password }),
      ),
    ).toEqual({ message: INVALID_RESET_LINK_MESSAGE, linkFailed: true });
    expect(emailForResetToken).not.toHaveBeenCalled();
  });

  it("gives the same answer when the token is used up in the meantime", async () => {
    api.resetPassword.mockRejectedValue(
      new APIError("BAD_REQUEST", { code: "INVALID_TOKEN", message: "x" }),
    );

    expect(await resetPasswordAction(empty, attempt)).toEqual({
      message: INVALID_RESET_LINK_MESSAGE,
      linkFailed: true,
    });
    expect(api.signInEmail).not.toHaveBeenCalled();
  });

  it("lets server failures through", async () => {
    api.resetPassword.mockRejectedValue(new Error("connection refused"));

    await expect(resetPasswordAction(empty, attempt)).rejects.toThrow(
      "connection refused",
    );
  });
});
