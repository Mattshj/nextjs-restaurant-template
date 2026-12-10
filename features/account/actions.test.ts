import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CHECK_INBOX_MESSAGE,
  EMAIL_NOT_CONFIRMED_MESSAGE,
  EMAIL_NOT_CONFIRMED_NO_RESEND_MESSAGE,
  GUEST_INVALID_CREDENTIALS_MESSAGE,
  GUEST_SIGN_IN_MISSING_MESSAGE,
  INVALID_VERIFICATION_LINK_MESSAGE,
  NEW_LINK_MISSING_MESSAGE,
  NEW_LINK_SENT_MESSAGE,
  SIGN_UP_MISSING_MESSAGE,
  TOO_MANY_ACCOUNT_EMAILS_MESSAGE,
  TOO_MANY_GUEST_SIGN_IN_ATTEMPTS_MESSAGE,
} from "@/lib/accounts/rules";
import {
  BOOKING_NOT_FOUND_MESSAGE,
  BookingNotFoundError,
  TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
} from "@/lib/booking";
import { clientKeyFor } from "@/lib/client-key";

import {
  cancelAccountBookingAction,
  changeAccountBookingAction,
  findTimesForAccountChangeAction,
  getAccountBookingHistoryAction,
  guestSignInAction,
  guestSignOutAction,
  requestNewLinkAction,
  signUpAction,
  verifyEmailAction,
} from "./actions";

const api = {
  signUpEmail: vi.fn(),
  signInEmail: vi.fn(),
  sendVerificationEmail: vi.fn(),
  verifyEmail: vi.fn(),
  signOut: vi.fn(),
};
// requireGuest() redirects without a session, as the real one does.
let signedIn: { name: string; email: string } | null = null;
vi.mock("@/lib/accounts", () => ({
  getGuestAuth: () => ({ api }),
  requireGuest: async () => {
    if (!signedIn) throw new Redirect("/sign-in");
    return {
      id: "guest-1",
      emailVerified: true,
      phone: null,
      createdAt: new Date("2026-11-01T12:00:00Z"),
      ...signedIn,
    };
  },
}));

const bookingService = {
  getTimesForChange: vi.fn(),
  changeBooking: vi.fn(),
  cancelBooking: vi.fn(),
  getBookingTimeline: vi.fn(),
};
const manageLimiter = {
  consume: vi.fn<(key: string) => Promise<boolean>>(),
};

const signInLimiter = {
  consume: vi.fn<(key: string) => Promise<boolean>>(),
};
const emailLimiter = {
  consume: vi.fn<(key: string) => Promise<boolean>>(),
};
vi.mock("@/lib/services", () => ({
  getGuestSignInRateLimiter: () => signInLimiter,
  getAccountEmailRateLimiter: () => emailLimiter,
  getBookingService: () => bookingService,
  getManageRateLimiter: () => manageLimiter,
}));

// refresh() re-renders the page after a change; record that it was asked.
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));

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
const CLIENT_KEY = clientKeyFor(CLIENT_IP, SECRET);

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  requestHeaders = new Headers({ "x-forwarded-for": CLIENT_IP });
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({});
  signInLimiter.consume.mockReset().mockResolvedValue(true);
  emailLimiter.consume.mockReset().mockResolvedValue(true);
  manageLimiter.consume.mockReset().mockResolvedValue(true);
  for (const call of Object.values(bookingService)) call.mockReset();
  refresh.mockReset();
  signedIn = { name: "Alex Doe", email: "alex@example.com" };
});

describe("signUpAction", () => {
  const idle = { status: "idle", message: null, name: "", email: "" } as const;
  const alex = {
    name: " Alex Doe ",
    email: " Alex@Example.com ",
    password: "correct horse battery",
  };

  it("creates the account with the email in lower case and says to check the inbox", async () => {
    expect(await signUpAction(idle, form(alex))).toEqual({
      status: "sent",
      message: CHECK_INBOX_MESSAGE,
      name: "Alex Doe",
      email: "Alex@Example.com",
    });

    expect(api.signUpEmail).toHaveBeenCalledWith({
      body: {
        name: "Alex Doe",
        email: "alex@example.com",
        password: "correct horse battery",
      },
      headers: requestHeaders,
    });
    expect(emailLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
  });

  it("answers an email that already has an account exactly as a new one", async () => {
    // Better Auth answers a duplicate with a made-up user and queues
    // "you already have an account" instead (lib/accounts/config.ts).
    api.signUpEmail.mockResolvedValueOnce({ token: null, user: { id: "a" } });
    const first = await signUpAction(idle, form(alex));
    api.signUpEmail.mockResolvedValueOnce({ token: null, user: { id: "b" } });
    const second = await signUpAction(idle, form(alex));

    expect(second).toEqual(first);
  });

  it.each([
    ["no name", { ...alex, name: " " }, SIGN_UP_MISSING_MESSAGE],
    ["no password", { ...alex, password: "" }, SIGN_UP_MISSING_MESSAGE],
    [
      "an email without a domain",
      { ...alex, email: "alex@" },
      "Enter an email address like name@example.com.",
    ],
    [
      "a short password",
      { ...alex, password: "too short" },
      "Choose a password of 12 to 128 characters.",
    ],
  ])(
    "refuses %s without creating anything or counting it",
    async (_, fields, message) => {
      const state = await signUpAction(idle, form(fields));

      expect(state).toMatchObject({ status: "error", message });
      expect(api.signUpEmail).not.toHaveBeenCalled();
      expect(emailLimiter.consume).not.toHaveBeenCalled();
    },
  );

  it("refuses once the client has asked for too many emails", async () => {
    emailLimiter.consume.mockResolvedValue(false);

    expect(await signUpAction(idle, form(alex))).toEqual({
      status: "error",
      message: TOO_MANY_ACCOUNT_EMAILS_MESSAGE,
      name: "Alex Doe",
      email: "Alex@Example.com",
    });
    expect(api.signUpEmail).not.toHaveBeenCalled();
  });
});

describe("guestSignInAction", () => {
  const empty = { message: null, email: "" };
  const attempt = form({
    email: " Alex@Example.com ",
    password: "correct horse battery",
  });

  it("signs in with the email in lower case and goes to the account", async () => {
    await expect(guestSignInAction(empty, attempt)).rejects.toThrow(
      new Redirect("/account"),
    );

    expect(api.signInEmail).toHaveBeenCalledWith({
      body: { email: "alex@example.com", password: "correct horse battery" },
      headers: requestHeaders,
    });
    expect(signInLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
  });

  it.each([
    ["no email", { password: "correct horse battery" }],
    ["no password", { email: "alex@example.com" }],
  ])("asks for both fields when given %s", async (_, fields) => {
    expect(await guestSignInAction(empty, form(fields))).toMatchObject({
      message: GUEST_SIGN_IN_MISSING_MESSAGE,
    });
    expect(signInLimiter.consume).not.toHaveBeenCalled();
  });

  it("refuses once the client is over the limit, without checking the password", async () => {
    signInLimiter.consume.mockResolvedValue(false);

    expect(await guestSignInAction(empty, attempt)).toEqual({
      message: TOO_MANY_GUEST_SIGN_IN_ATTEMPTS_MESSAGE,
      email: "Alex@Example.com",
    });
    expect(api.signInEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["a wrong password or unknown email", "UNAUTHORIZED"],
    ["an email Better Auth can't parse", "BAD_REQUEST"],
  ] as const)("gives one message for %s", async (_, status) => {
    api.signInEmail.mockRejectedValue(
      new APIError(status, { message: "Invalid email or password" }),
    );

    expect(await guestSignInAction(empty, attempt)).toEqual({
      message: GUEST_INVALID_CREDENTIALS_MESSAGE,
      email: "Alex@Example.com",
    });
    expect(api.sendVerificationEmail).not.toHaveBeenCalled();
  });

  describe("with the right password on an unconfirmed email", () => {
    beforeEach(() => {
      api.signInEmail.mockRejectedValue(
        new APIError("FORBIDDEN", {
          code: "EMAIL_NOT_VERIFIED",
          message: "Email not verified",
        }),
      );
    });

    it("sends a new link and says so", async () => {
      expect(await guestSignInAction(empty, attempt)).toEqual({
        message: EMAIL_NOT_CONFIRMED_MESSAGE,
        email: "Alex@Example.com",
      });
      expect(emailLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
      expect(api.sendVerificationEmail).toHaveBeenCalledWith({
        body: { email: "alex@example.com" },
      });
    });

    it("sends nothing once the client has asked for too many emails", async () => {
      emailLimiter.consume.mockResolvedValue(false);

      expect(await guestSignInAction(empty, attempt)).toEqual({
        message: EMAIL_NOT_CONFIRMED_NO_RESEND_MESSAGE,
        email: "Alex@Example.com",
      });
      expect(api.sendVerificationEmail).not.toHaveBeenCalled();
    });
  });

  it("lets server failures through, so they aren't mistaken for a wrong password", async () => {
    api.signInEmail.mockRejectedValue(new Error("connection refused"));

    await expect(guestSignInAction(empty, attempt)).rejects.toThrow(
      "connection refused",
    );
  });
});

describe("verifyEmailAction", () => {
  const empty = { message: null };

  it("confirms the email with the token and goes to the account", async () => {
    await expect(
      verifyEmailAction(empty, form({ token: "signed.token.value" })),
    ).rejects.toThrow(new Redirect("/account"));

    expect(api.verifyEmail).toHaveBeenCalledWith({
      query: { token: "signed.token.value" },
      headers: requestHeaders,
    });
  });

  it.each([
    ["has expired", "TOKEN_EXPIRED"],
    ["isn't valid", "INVALID_TOKEN"],
    ["names no account", "USER_NOT_FOUND"],
  ])("gives one message when the token %s", async (_, code) => {
    api.verifyEmail.mockRejectedValue(
      new APIError("UNAUTHORIZED", { code, message: code }),
    );

    expect(
      await verifyEmailAction(empty, form({ token: "signed.token.value" })),
    ).toEqual({ message: INVALID_VERIFICATION_LINK_MESSAGE });
  });

  it("gives the same message without a token, without asking Better Auth", async () => {
    expect(await verifyEmailAction(empty, form({}))).toEqual({
      message: INVALID_VERIFICATION_LINK_MESSAGE,
    });
    expect(api.verifyEmail).not.toHaveBeenCalled();
  });
});

describe("requestNewLinkAction", () => {
  const idle = { status: "idle", message: null, email: "" } as const;

  it("asks Better Auth for a new link, without the request's cookies", async () => {
    expect(
      await requestNewLinkAction(idle, form({ email: " Alex@Example.com " })),
    ).toEqual({
      status: "sent",
      message: NEW_LINK_SENT_MESSAGE,
      email: "Alex@Example.com",
    });
    expect(api.sendVerificationEmail).toHaveBeenCalledWith({
      body: { email: "alex@example.com" },
    });
    expect(emailLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
  });

  it("answers the same when Better Auth refuses the address", async () => {
    api.sendVerificationEmail.mockRejectedValue(
      new APIError("BAD_REQUEST", { message: "Invalid email" }),
    );

    expect(
      await requestNewLinkAction(idle, form({ email: "not-an-email" })),
    ).toMatchObject({ status: "sent", message: NEW_LINK_SENT_MESSAGE });
  });

  it("asks for an email", async () => {
    expect(await requestNewLinkAction(idle, form({ email: " " }))).toEqual({
      status: "error",
      message: NEW_LINK_MISSING_MESSAGE,
      email: "",
    });
    expect(emailLimiter.consume).not.toHaveBeenCalled();
  });

  it("sends nothing once the client has asked for too many emails", async () => {
    emailLimiter.consume.mockResolvedValue(false);

    expect(
      await requestNewLinkAction(idle, form({ email: "alex@example.com" })),
    ).toMatchObject({
      status: "error",
      message: TOO_MANY_ACCOUNT_EMAILS_MESSAGE,
    });
    expect(api.sendVerificationEmail).not.toHaveBeenCalled();
  });
});

describe("guestSignOutAction", () => {
  it("ends the session and returns to the home page", async () => {
    await expect(guestSignOutAction()).rejects.toThrow(new Redirect("/"));

    expect(api.signOut).toHaveBeenCalledWith({ headers: requestHeaders });
  });
});

describe("account booking actions", () => {
  const booking = {
    reference: "7K3Q9P",
    status: "confirmed",
    request: {
      locationId: "downtown",
      date: "2026-12-20",
      time: "19:00",
      partySize: 2,
    },
    guestName: "Alex Doe",
    canChange: true,
  };
  const ownLookup = { reference: "7K3Q9P", email: "alex@example.com" };
  const change = { date: "2026-12-21", time: "18:00", partySize: 4 };

  it("cancel with the reference and the session's email, never another", async () => {
    bookingService.cancelBooking.mockResolvedValue({
      ...booking,
      status: "cancelled",
      canChange: false,
    });

    expect(await cancelAccountBookingAction("hw-7k3q9p")).toMatchObject({
      ok: true,
      value: { status: "cancelled" },
    });
    expect(bookingService.cancelBooking).toHaveBeenCalledWith(ownLookup);
    expect(manageLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
    // The account's counts are read again.
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("change with the parsed change and the session's email", async () => {
    bookingService.changeBooking.mockResolvedValue({
      ...booking,
      request: { ...booking.request, ...change },
    });

    expect(await changeAccountBookingAction("7K3Q9P", change)).toMatchObject({
      ok: true,
    });
    expect(bookingService.changeBooking).toHaveBeenCalledWith(
      ownLookup,
      change,
    );
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("find times with the parsed search and the session's email", async () => {
    bookingService.getTimesForChange.mockResolvedValue([{ time: "18:00" }]);

    expect(
      await findTimesForAccountChangeAction("7K3Q9P", {
        date: "2026-12-21",
        partySize: 4,
      }),
    ).toEqual({ ok: true, value: [{ time: "18:00" }] });
    expect(bookingService.getTimesForChange).toHaveBeenCalledWith(ownLookup, {
      date: "2026-12-21",
      partySize: 4,
    });
  });

  it("give someone else's booking the manage page's not-found answer", async () => {
    bookingService.cancelBooking.mockRejectedValue(
      new BookingNotFoundError(BOOKING_NOT_FOUND_MESSAGE),
    );

    expect(await cancelAccountBookingAction("ZZZZZZ")).toEqual({
      ok: false,
      error: "booking-not-found",
      message: BOOKING_NOT_FOUND_MESSAGE,
    });
    // Nothing changed, so nothing to read again.
    expect(refresh).not.toHaveBeenCalled();
  });

  it("send a signed-out guest to sign in before doing anything", async () => {
    signedIn = null;

    await expect(cancelAccountBookingAction("7K3Q9P")).rejects.toThrow(
      new Redirect("/sign-in"),
    );
    // Even bad input redirects first.
    await expect(
      changeAccountBookingAction("7K3Q9P", "not a change"),
    ).rejects.toThrow(new Redirect("/sign-in"));
    expect(manageLimiter.consume).not.toHaveBeenCalled();
    expect(bookingService.cancelBooking).not.toHaveBeenCalled();
    expect(bookingService.changeBooking).not.toHaveBeenCalled();
  });

  it("count towards the manage limit, and stop once over it", async () => {
    manageLimiter.consume.mockResolvedValue(false);

    expect(await cancelAccountBookingAction("7K3Q9P")).toEqual({
      ok: false,
      error: "too-many-attempts",
      message: TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
    });
    expect(bookingService.cancelBooking).not.toHaveBeenCalled();
  });

  it("refuse a change that isn't one, without asking the service", async () => {
    expect(
      await changeAccountBookingAction("7K3Q9P", { date: 4 }),
    ).toMatchObject({ ok: false, error: "invalid-request" });
    expect(bookingService.changeBooking).not.toHaveBeenCalled();
  });
});

describe("getAccountBookingHistoryAction", () => {
  const history = [
    { kind: "confirmed", by: "guest", at: "2026-12-04T17:02:00.000Z" },
  ];

  it("reads the history with the reference and the session's email, never another", async () => {
    bookingService.getBookingTimeline.mockResolvedValue(history);

    expect(await getAccountBookingHistoryAction("hw-7k3q9p")).toEqual({
      ok: true,
      value: history,
    });
    expect(bookingService.getBookingTimeline).toHaveBeenCalledWith({
      reference: "7K3Q9P",
      email: "alex@example.com",
    });
    expect(manageLimiter.consume).toHaveBeenCalledWith(CLIENT_KEY);
  });

  it("answers another guest's booking as not found", async () => {
    bookingService.getBookingTimeline.mockRejectedValue(
      new BookingNotFoundError(BOOKING_NOT_FOUND_MESSAGE),
    );

    expect(await getAccountBookingHistoryAction("ZZZZZZ")).toEqual({
      ok: false,
      error: "booking-not-found",
      message: BOOKING_NOT_FOUND_MESSAGE,
    });
  });

  it("sends a signed-out guest to sign in before doing anything", async () => {
    signedIn = null;

    await expect(getAccountBookingHistoryAction("7K3Q9P")).rejects.toThrow(
      new Redirect("/sign-in"),
    );
    expect(manageLimiter.consume).not.toHaveBeenCalled();
    expect(bookingService.getBookingTimeline).not.toHaveBeenCalled();
  });

  it("counts towards the manage limit, and stops once over it", async () => {
    manageLimiter.consume.mockResolvedValue(false);

    expect(await getAccountBookingHistoryAction("7K3Q9P")).toMatchObject({
      ok: false,
      error: "too-many-attempts",
    });
    expect(bookingService.getBookingTimeline).not.toHaveBeenCalled();
  });

  it("refuses something that isn't a reference, without asking the service", async () => {
    expect(await getAccountBookingHistoryAction({ id: 1 })).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
    expect(bookingService.getBookingTimeline).not.toHaveBeenCalled();
  });
});
