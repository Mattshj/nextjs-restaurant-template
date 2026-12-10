import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  INVALID_CREDENTIALS_MESSAGE,
  SIGN_IN_MISSING_MESSAGE,
  TOO_MANY_SIGN_IN_ATTEMPTS_MESSAGE,
} from "@/lib/auth/rules";
import { clientKeyFor } from "@/lib/client-key";

import { signInAction, signOutAction } from "./actions";

const api = {
  signInEmail: vi.fn(),
  signOut: vi.fn(),
};
vi.mock("@/lib/auth", () => ({ getAuth: () => ({ api }) }));

const rateLimiter = {
  consume: vi.fn<(key: string) => Promise<boolean>>(async () => true),
};
vi.mock("@/lib/services", () => ({
  getSignInRateLimiter: () => rateLimiter,
}));

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

// redirect() ends the action by throwing; record where it was going.
class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

const SECRET = "test-secret";
const CLIENT_IP = "203.0.113.9";
const empty = { message: null, email: "" };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  requestHeaders = new Headers({ "x-forwarded-for": CLIENT_IP });
  api.signInEmail.mockReset().mockResolvedValue({});
  api.signOut.mockReset().mockResolvedValue({ success: true });
  rateLimiter.consume.mockReset().mockResolvedValue(true);
});

describe("signInAction", () => {
  it("signs in with the email in lower case and goes to the dashboard", async () => {
    await expect(
      signInAction(
        empty,
        form({ email: " Sam@Example.com ", password: "correct horse" }),
      ),
    ).rejects.toThrow(new Redirect("/host"));

    expect(api.signInEmail).toHaveBeenCalledWith({
      body: { email: "sam@example.com", password: "correct horse" },
      headers: requestHeaders,
    });
    expect(rateLimiter.consume).toHaveBeenCalledWith(
      clientKeyFor(CLIENT_IP, SECRET),
    );
  });

  it.each([
    ["no email", { password: "correct horse" }],
    ["a blank email", { email: "  ", password: "correct horse" }],
    ["no password", { email: "sam@example.com" }],
  ])(
    "asks for both fields when given %s, without an attempt",
    async (_, fields) => {
      const state = await signInAction(empty, form(fields));

      expect(state.message).toBe(SIGN_IN_MISSING_MESSAGE);
      expect(api.signInEmail).not.toHaveBeenCalled();
      expect(rateLimiter.consume).not.toHaveBeenCalled();
    },
  );

  it("refuses once the client is over the limit, without checking the password", async () => {
    rateLimiter.consume.mockResolvedValue(false);

    expect(
      await signInAction(
        empty,
        form({ email: "sam@example.com", password: "correct horse" }),
      ),
    ).toEqual({
      message: TOO_MANY_SIGN_IN_ATTEMPTS_MESSAGE,
      email: "sam@example.com",
    });
    expect(api.signInEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["a wrong password or unknown email", "UNAUTHORIZED"],
    ["an email Better Auth can't parse", "BAD_REQUEST"],
  ] as const)(
    "gives one message for %s and keeps the email",
    async (_, status) => {
      api.signInEmail.mockRejectedValue(
        new APIError(status, { message: "Invalid email or password" }),
      );

      expect(
        await signInAction(
          empty,
          form({ email: "Sam@example.com", password: "wrong" }),
        ),
      ).toEqual({
        message: INVALID_CREDENTIALS_MESSAGE,
        email: "Sam@example.com",
      });
    },
  );

  it("lets server failures through, so they aren't mistaken for a wrong password", async () => {
    api.signInEmail.mockRejectedValue(new Error("connection refused"));

    await expect(
      signInAction(
        empty,
        form({ email: "sam@example.com", password: "correct horse" }),
      ),
    ).rejects.toThrow("connection refused");
  });
});

describe("signOutAction", () => {
  it("ends the session and returns to the sign-in page", async () => {
    await expect(signOutAction()).rejects.toThrow(
      new Redirect("/staff/sign-in"),
    );

    expect(api.signOut).toHaveBeenCalledWith({ headers: requestHeaders });
  });
});
