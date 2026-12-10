import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CURRENT_PASSWORD_MISSING_MESSAGE,
  DELETE_PASSWORD_MISSING_MESSAGE,
  NEW_PASSWORD_LENGTH_MESSAGE,
  PASSWORD_CHANGED_MESSAGE,
  PASSWORDS_DIFFER_MESSAGE,
  PREFERENCES_SAVED_MESSAGE,
  PROFILE_SAVED_MESSAGE,
  TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
} from "@/lib/accounts/rules";
import { clientKeyFor } from "@/lib/client-key";

import {
  changePasswordAction,
  deleteAccountAction,
  signOutEverywhereAction,
  updatePreferencesAction,
  updateProfileAction,
} from "./settings-actions";

const api = {
  changePassword: vi.fn(),
  revokeSessions: vi.fn(),
  deleteUser: vi.fn(),
};
// requireGuest() redirects without a session, as the real one does.
let signedIn = true;
vi.mock("@/lib/accounts", () => ({
  getGuestAuth: () => ({ api }),
  requireGuest: async () => {
    if (!signedIn) throw new Redirect("/sign-in");
    return {
      id: "guest-1",
      name: "Alex Doe",
      email: "alex@example.com",
      emailVerified: true,
      phone: null,
      createdAt: new Date("2026-11-01T12:00:00Z"),
    };
  },
}));

const db = { name: "the app's database" };
vi.mock("@/lib/db", () => ({ getDb: () => db }));
const updateGuestProfile = vi.fn();
const updateGuestPreferences = vi.fn();
vi.mock("@/lib/accounts/config", () => ({
  updateGuestProfile: (...args: unknown[]) => updateGuestProfile(...args),
  updateGuestPreferences: (...args: unknown[]) =>
    updateGuestPreferences(...args),
}));

const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));

const signInLimiter = { consume: vi.fn<(key: string) => Promise<boolean>>() };
vi.mock("@/lib/services", () => ({
  getGuestSignInRateLimiter: () => signInLimiter,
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
const CLIENT_KEY = clientKeyFor(CLIENT_IP, SECRET);

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const wrongPassword = () =>
  new APIError("BAD_REQUEST", {
    code: "INVALID_PASSWORD",
    message: "Invalid password",
  });

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  requestHeaders = new Headers({ "x-forwarded-for": CLIENT_IP });
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({});
  signInLimiter.consume.mockReset().mockResolvedValue(true);
  updateGuestProfile.mockReset().mockResolvedValue(undefined);
  updateGuestPreferences.mockReset().mockResolvedValue(undefined);
  refresh.mockReset();
  signedIn = true;
});

describe("updateProfileAction", () => {
  const idle = { status: "idle", message: null, name: "", phone: "" } as const;

  it("saves the signed-in guest's details, trimmed, and shows them again", async () => {
    expect(
      await updateProfileAction(
        idle,
        form({ name: " Alex Dee ", phone: " 416 555 0199 " }),
      ),
    ).toEqual({
      status: "saved",
      message: PROFILE_SAVED_MESSAGE,
      name: "Alex Dee",
      phone: "416 555 0199",
    });
    expect(updateGuestProfile).toHaveBeenCalledWith(db, "guest-1", {
      name: "Alex Dee",
      phone: "416 555 0199",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("only ever saves the session's guest, whatever is posted", async () => {
    await updateProfileAction(
      idle,
      form({ id: "guest-2", name: "Alex Doe", phone: "" }),
    );

    expect(updateGuestProfile).toHaveBeenCalledWith(db, "guest-1", {
      name: "Alex Doe",
      phone: null,
    });
  });

  it("refuses invalid details without saving", async () => {
    expect(
      await updateProfileAction(idle, form({ name: " ", phone: "" })),
    ).toMatchObject({ status: "error", message: "Enter your name." });
    expect(updateGuestProfile).not.toHaveBeenCalled();
  });

  it("sends a signed-out visitor to sign in", async () => {
    signedIn = false;

    await expect(
      updateProfileAction(idle, form({ name: "Alex Doe", phone: "" })),
    ).rejects.toThrow(new Redirect("/sign-in"));
    expect(updateGuestProfile).not.toHaveBeenCalled();
  });
});

describe("updatePreferencesAction", () => {
  const idle = { status: "idle", message: null } as const;

  it("saves the signed-in guest's preferences", async () => {
    expect(
      await updatePreferencesAction(
        idle,
        form({
          id: "guest-2",
          reminderEmails: "on",
          defaultPartySize: "4",
          favouriteLocationId: "riverside",
        }),
      ),
    ).toEqual({ status: "saved", message: PREFERENCES_SAVED_MESSAGE });
    expect(updateGuestPreferences).toHaveBeenCalledWith(db, "guest-1", {
      reminderEmails: true,
      defaultPartySize: 4,
      favouriteLocationId: "riverside",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("turns reminders off when the box is left unticked", async () => {
    await updatePreferencesAction(
      idle,
      form({ defaultPartySize: "", favouriteLocationId: "" }),
    );

    expect(updateGuestPreferences).toHaveBeenCalledWith(db, "guest-1", {
      reminderEmails: false,
      defaultPartySize: null,
      favouriteLocationId: null,
    });
  });

  it("refuses a value that isn't in the lists without saving", async () => {
    expect(
      await updatePreferencesAction(
        idle,
        form({ defaultPartySize: "40", favouriteLocationId: "" }),
      ),
    ).toEqual({
      status: "error",
      message: "Choose a party size from the list.",
    });
    expect(updateGuestPreferences).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends a signed-out visitor to sign in", async () => {
    signedIn = false;

    await expect(
      updatePreferencesAction(idle, form({ reminderEmails: "on" })),
    ).rejects.toThrow(new Redirect("/sign-in"));
    expect(updateGuestPreferences).not.toHaveBeenCalled();
  });
});

describe("changePasswordAction", () => {
  const idle = { status: "idle", message: null } as const;
  const newPassword = "a brand new password";
  const fields = {
    currentPassword: "correct horse battery",
    newPassword,
    confirmPassword: newPassword,
  };

  it("changes the password and signs out every other session", async () => {
    expect(await changePasswordAction(idle, form(fields))).toEqual({
      status: "saved",
      message: PASSWORD_CHANGED_MESSAGE,
    });
    expect(api.changePassword).toHaveBeenCalledWith({
      body: {
        currentPassword: "correct horse battery",
        newPassword,
        revokeOtherSessions: true,
      },
      headers: requestHeaders,
    });
    expect(signInLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
  });

  it("gives one message for a wrong current password", async () => {
    api.changePassword.mockRejectedValue(wrongPassword());

    expect(await changePasswordAction(idle, form(fields))).toEqual({
      status: "error",
      message: WRONG_PASSWORD_MESSAGE,
    });
  });

  it.each([
    [
      "no current password",
      { ...fields, currentPassword: "" },
      CURRENT_PASSWORD_MISSING_MESSAGE,
    ],
    [
      "a short new password",
      { ...fields, newPassword: "short", confirmPassword: "short" },
      NEW_PASSWORD_LENGTH_MESSAGE,
    ],
    [
      "a confirmation that differs",
      { ...fields, confirmPassword: "something else entirely" },
      PASSWORDS_DIFFER_MESSAGE,
    ],
  ])(
    "refuses %s without checking or counting anything",
    async (_, posted, message) => {
      expect(await changePasswordAction(idle, form(posted))).toEqual({
        status: "error",
        message,
      });
      expect(signInLimiter.consume).not.toHaveBeenCalled();
      expect(api.changePassword).not.toHaveBeenCalled();
    },
  );

  it("refuses once the client is over the sign-in limit, without checking the password", async () => {
    signInLimiter.consume.mockResolvedValue(false);

    expect(await changePasswordAction(idle, form(fields))).toEqual({
      status: "error",
      message: TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE,
    });
    expect(api.changePassword).not.toHaveBeenCalled();
  });
});

describe("signOutEverywhereAction", () => {
  it("ends every session and returns to the home page", async () => {
    await expect(signOutEverywhereAction()).rejects.toThrow(new Redirect("/"));

    expect(api.revokeSessions).toHaveBeenCalledWith({
      headers: requestHeaders,
    });
  });

  it("sends a signed-out visitor to sign in", async () => {
    signedIn = false;

    await expect(signOutEverywhereAction()).rejects.toThrow(
      new Redirect("/sign-in"),
    );
    expect(api.revokeSessions).not.toHaveBeenCalled();
  });
});

describe("deleteAccountAction", () => {
  const empty = { message: null };

  it("deletes the account with the password and returns to the home page", async () => {
    await expect(
      deleteAccountAction(empty, form({ password: "correct horse battery" })),
    ).rejects.toThrow(new Redirect("/"));

    expect(api.deleteUser).toHaveBeenCalledWith({
      body: { password: "correct horse battery" },
      headers: requestHeaders,
    });
    expect(signInLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
  });

  it("never deletes without a password", async () => {
    expect(await deleteAccountAction(empty, form({ password: "" }))).toEqual({
      message: DELETE_PASSWORD_MISSING_MESSAGE,
    });
    expect(api.deleteUser).not.toHaveBeenCalled();
  });

  it("gives one message for a wrong password", async () => {
    api.deleteUser.mockRejectedValue(wrongPassword());

    expect(
      await deleteAccountAction(empty, form({ password: "not the password" })),
    ).toEqual({ message: WRONG_PASSWORD_MESSAGE });
  });

  it("refuses once the client is over the sign-in limit", async () => {
    signInLimiter.consume.mockResolvedValue(false);

    expect(
      await deleteAccountAction(
        empty,
        form({ password: "correct horse battery" }),
      ),
    ).toEqual({ message: TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE });
    expect(api.deleteUser).not.toHaveBeenCalled();
  });

  it("lets server failures through", async () => {
    api.deleteUser.mockRejectedValue(new Error("connection refused"));

    await expect(
      deleteAccountAction(empty, form({ password: "correct horse battery" })),
    ).rejects.toThrow("connection refused");
  });
});
