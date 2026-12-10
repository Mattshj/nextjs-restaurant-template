import { APIError } from "better-auth/api";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createStaffAuth } from "@/lib/auth/config";
import { createStaffMember } from "@/lib/auth/staff-accounts";
import { UNIQUE_VIOLATION, violates } from "@/lib/db/errors";
import {
  emailOutbox,
  guestAccounts,
  guests,
  guestSessions,
  type AccountEmailDetails,
} from "@/lib/db/schema";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { createGuestAuth } from "./config";
import { GUEST_SESSION_DAYS } from "./rules";

const { db, close } = connectTestDb();

const baseURL = "http://localhost:3000";
const secret = "integration-test-secret-integration-test-secret";
const auth = createGuestAuth(db, {
  baseURL,
  siteUrl: new URL("https://hearthwick.example"),
  secret,
});
const staffAuth = createStaffAuth(db, { baseURL, secret });

const alex = {
  name: "Alex Doe",
  email: "alex@example.com",
  password: "correct horse battery",
};

const CHECK_VIOLATION = "23514";

/** The cookie header a browser would send back after these responses. */
function cookiesFrom(headers: Headers) {
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return new Headers({ cookie });
}

/** The session token a cookie header carries, signature included. */
function sessionToken(cookies: Headers, prefix: string) {
  const match = new RegExp(`${prefix}\\.session_token=([^;]+)`).exec(
    cookies.get("cookie") ?? "",
  );
  if (!match) throw new Error(`No ${prefix} session cookie.`);
  return match[1];
}

/** The error a call rejects with, so tests can inspect or compare it. */
async function failureOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return error;
  }
  throw new Error("Expected the call to fail.");
}

function errorCode(error: unknown) {
  return error instanceof APIError ? error.body?.code : undefined;
}

async function queued(kind?: string) {
  const rows = await db
    .select()
    .from(emailOutbox)
    .orderBy(asc(emailOutbox.createdAt));
  return kind ? rows.filter((row) => row.kind === kind) : rows;
}

/** The token in the latest verification email to `email`. */
async function verificationToken(email = alex.email) {
  const rows = (await queued("account_verification")).filter(
    (row) => row.recipient === email,
  );
  const { url } = rows.at(-1)?.details as AccountEmailDetails;
  if (!url) throw new Error("No verification link.");
  const token = new URL(url).searchParams.get("token");
  if (!token) throw new Error("No token in the link.");
  return token;
}

/** Confirms the email with its link's token; returns the new session's cookies. */
async function verify(token: string) {
  const { headers } = await auth.api.verifyEmail({
    query: { token },
    returnHeaders: true,
  });
  return cookiesFrom(headers);
}

async function signIn(email = alex.email, password = alex.password) {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  return cookiesFrom(headers);
}

beforeEach(async () => {
  await truncateAll(db);
});

afterAll(async () => {
  await close();
});

describe("guests constraints", () => {
  const row = { name: "Alex Doe", email: "alex@example.com" };

  it("keeps emails in lower case and unique", async () => {
    await expect(
      db.insert(guests).values({ ...row, email: "Alex@example.com" }),
    ).rejects.toSatisfy((error) =>
      violates(error, CHECK_VIOLATION, "guests_email_lower_case"),
    );
    await db.insert(guests).values(row);
    await expect(db.insert(guests).values(row)).rejects.toSatisfy((error) =>
      violates(error, UNIQUE_VIOLATION, "guests_email_unique"),
    );
  });

  it.each([
    ["a blank name", { name: "   " }, "guests_name_length"],
    [
      "a name over 100 characters",
      { name: "A".repeat(101) },
      "guests_name_length",
    ],
    [
      "an email over 254 characters",
      { email: `${"a".repeat(250)}@x.io` },
      "guests_email_length",
    ],
    [
      "a phone over 30 characters",
      { phone: "1".repeat(31) },
      "guests_phone_length",
    ],
  ])("refuses %s", async (_, change, constraint) => {
    await expect(
      db.insert(guests).values({ ...row, ...change }),
    ).rejects.toSatisfy((error) =>
      violates(error, CHECK_VIOLATION, constraint),
    );
  });

  it("accepts the longest values and no phone", async () => {
    await db.insert(guests).values({
      name: "A".repeat(100),
      email: `${"a".repeat(248)}@x.io`,
      phone: "1".repeat(30),
    });
    await db.insert(guests).values(row);

    expect(await db.$count(guests)).toBe(2);
  });
});

describe("signing up", () => {
  it("creates an unconfirmed guest and queues a link to confirm the email", async () => {
    const result = await auth.api.signUpEmail({ body: alex });

    expect(result.token).toBeNull();
    const [guest] = await db.select().from(guests);
    expect(guest).toMatchObject({
      name: "Alex Doe",
      email: "alex@example.com",
      emailVerified: false,
    });
    const [account] = await db
      .select()
      .from(guestAccounts)
      .where(eq(guestAccounts.userId, guest.id));
    expect(account).toMatchObject({ providerId: "credential" });
    expect(account.password).not.toContain(alex.password);
    // Not signed in until the email is confirmed.
    expect(await db.$count(guestSessions)).toBe(0);

    const [email] = await queued();
    expect(email).toMatchObject({
      kind: "account_verification",
      bookingId: null,
      recipient: "alex@example.com",
      details: {
        name: "Alex Doe",
        url: expect.stringMatching(
          /^https:\/\/hearthwick\.example\/verify-email\?token=[\w.-]+$/,
        ),
      },
    });
  });

  it("answers an email that has an account as a new one, and tells its owner instead", async () => {
    const first = await auth.api.signUpEmail({ body: alex });
    const again = await auth.api.signUpEmail({
      body: { ...alex, name: "Someone Else", email: "ALEX@example.com" },
    });

    expect(again.token).toBeNull();
    expect(Object.keys(again).sort()).toEqual(Object.keys(first).sort());
    expect(Object.keys(again.user).sort()).toEqual(
      Object.keys(first.user).sort(),
    );
    expect(await db.$count(guests)).toBe(1);
    expect(await queued("account_exists")).toMatchObject([
      {
        recipient: "alex@example.com",
        bookingId: null,
        // The owner's name, not the one typed by whoever tried.
        details: { name: "Alex Doe", url: null },
      },
    ]);
    expect(await queued("account_verification")).toHaveLength(1);
  });
});

describe("signing in", () => {
  it("is refused until the email is confirmed, and starts no session", async () => {
    await auth.api.signUpEmail({ body: alex });

    const error = await failureOf(signIn());

    expect(errorCode(error)).toBe("EMAIL_NOT_VERIFIED");
    expect(await db.$count(guestSessions)).toBe(0);
    // Better Auth sends no link itself: the action asks for one.
    expect(await queued("account_verification")).toHaveLength(1);
  });

  it("gives an unconfirmed account the same answer as anyone for a wrong password", async () => {
    await auth.api.signUpEmail({ body: alex });

    const wrongPassword = await failureOf(
      signIn(alex.email, "not the password"),
    );
    const unknownEmail = await failureOf(signIn("nobody@example.com"));

    expect(errorCode(wrongPassword)).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(errorCode(unknownEmail)).toBe("INVALID_EMAIL_OR_PASSWORD");
  });
});

describe("confirming the email", () => {
  it("signs the guest in, for 30 days, without recording their address", async () => {
    await auth.api.signUpEmail({ body: alex });

    const cookies = await verify(await verificationToken());

    expect(sessionToken(cookies, "hw-guest")).toBeTruthy();
    const session = await auth.api.getSession({ headers: cookies });
    expect(session?.user).toMatchObject({
      email: "alex@example.com",
      emailVerified: true,
    });
    const [row] = await db.select().from(guestSessions);
    // With IP tracking off, Better Auth writes an empty string.
    expect(row.ipAddress).toBeFalsy();
    const days = (row.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(GUEST_SESSION_DAYS - 0.01);
    expect(days).toBeLessThanOrEqual(GUEST_SESSION_DAYS);
  });

  it("does nothing more when the link is used again", async () => {
    await auth.api.signUpEmail({ body: alex });
    const token = await verificationToken();
    await verify(token);

    const again = await verify(token);

    expect(again.get("cookie")).not.toContain("hw-guest.session_token");
    expect(await db.$count(guestSessions)).toBe(1);
  });

  it("refuses a token that has been tampered with", async () => {
    await auth.api.signUpEmail({ body: alex });
    const token = await verificationToken();

    const error = await failureOf(verify(`${token.slice(0, -2)}xx`));

    expect(errorCode(error)).toBe("INVALID_TOKEN");
    const [guest] = await db.select().from(guests);
    expect(guest.emailVerified).toBe(false);
  });
});

describe("asking for a new link", () => {
  it("queues one only for an account waiting to be confirmed", async () => {
    await auth.api.signUpEmail({ body: alex });
    await auth.api.signUpEmail({
      body: { ...alex, email: "sam@example.com" },
    });
    await verify(await verificationToken("sam@example.com"));
    const before = (await queued()).length;

    await auth.api.sendVerificationEmail({ body: { email: alex.email } });
    await auth.api.sendVerificationEmail({
      body: { email: "sam@example.com" },
    });
    await auth.api.sendVerificationEmail({
      body: { email: "nobody@example.com" },
    });

    const added = (await queued()).slice(before);
    expect(added).toMatchObject([
      { kind: "account_verification", recipient: alex.email },
    ]);
  });
});

describe("the whole flow", () => {
  it("signs up, confirms, signs out and signs in again", async () => {
    await auth.api.signUpEmail({ body: alex });
    const confirmed = await verify(await verificationToken());

    await auth.api.signOut({ headers: confirmed });
    expect(await auth.api.getSession({ headers: confirmed })).toBeNull();
    expect(await db.$count(guestSessions)).toBe(0);

    const signedIn = await signIn();
    const session = await auth.api.getSession({ headers: signedIn });
    expect(session?.user.name).toBe("Alex Doe");
  });
});

describe("guest and staff sessions", () => {
  async function guestCookies() {
    await auth.api.signUpEmail({ body: alex });
    return verify(await verificationToken());
  }

  async function staffCookies() {
    await createStaffMember(db, staffAuth, {
      name: "Sam Host",
      email: "sam@example.com",
      role: "host",
      password: "staff password 123",
    });
    const { headers } = await staffAuth.api.signInEmail({
      body: { email: "sam@example.com", password: "staff password 123" },
      returnHeaders: true,
    });
    return cookiesFrom(headers);
  }

  it("never open each other's area", async () => {
    const guest = await guestCookies();
    const staff = await staffCookies();

    expect(await staffAuth.api.getSession({ headers: guest })).toBeNull();
    expect(await auth.api.getSession({ headers: staff })).toBeNull();
  });

  it("aren't accepted under the other's cookie name", async () => {
    const guestToken = sessionToken(await guestCookies(), "hw-guest");
    const staffToken = sessionToken(await staffCookies(), "better-auth");

    expect(
      await staffAuth.api.getSession({
        headers: new Headers({
          cookie: `better-auth.session_token=${guestToken}`,
        }),
      }),
    ).toBeNull();
    expect(
      await auth.api.getSession({
        headers: new Headers({
          cookie: `hw-guest.session_token=${staffToken}`,
        }),
      }),
    ).toBeNull();
  });

  it("leave a staff member's email free for a guest account", async () => {
    await staffCookies();

    await auth.api.signUpEmail({
      body: { ...alex, email: "sam@example.com" },
    });

    expect(await queued("account_verification")).toMatchObject([
      { recipient: "sam@example.com" },
    ]);
  });
});
