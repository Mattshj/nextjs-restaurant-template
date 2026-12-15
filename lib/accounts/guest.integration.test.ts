import { APIError } from "better-auth/api";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createStaffAuth } from "@/lib/auth/config";
import { createStaffMember } from "@/lib/auth/staff-accounts";
import { UNIQUE_VIOLATION, violates } from "@/lib/db/errors";
import { sendDueEmails } from "@/lib/db/outbox";
import {
  bookings,
  diningTables,
  emailOutbox,
  guestAccounts,
  guests,
  guestSessions,
  locations,
  guestVerifications,
  type AccountEmailDetails,
} from "@/lib/db/schema";
import { seed } from "@/lib/db/seed";
import { createMemoryMailer } from "@/lib/email/mailer";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import {
  createGuestAuth,
  emailForResetToken,
  updateGuestPreferences,
  updateGuestProfile,
} from "./config";
import { GUEST_SESSION_DAYS, PASSWORD_RESET_LINK_MINUTES } from "./rules";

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
const FOREIGN_KEY_VIOLATION = "23503";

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

  it.each([0, 13])("refuses a usual party size of %i", async (size) => {
    await expect(
      db.insert(guests).values({ ...row, defaultPartySize: size }),
    ).rejects.toSatisfy((error) =>
      violates(error, CHECK_VIOLATION, "guests_default_party_size"),
    );
  });

  it("refuses a favourite location that doesn't exist", async () => {
    await expect(
      db.insert(guests).values({ ...row, favouriteLocationId: "uptown" }),
    ).rejects.toSatisfy((error) =>
      violates(
        error,
        FOREIGN_KEY_VIOLATION,
        "guests_favourite_location_id_locations_id_fk",
      ),
    );
  });

  it("forgets a favourite location when it closes", async () => {
    await db
      .insert(locations)
      .values({ id: "pop-up", name: "Pop-up", summary: "For a season." });
    await db
      .insert(guests)
      .values({ ...row, defaultPartySize: 12, favouriteLocationId: "pop-up" });

    await db.delete(locations).where(eq(locations.id, "pop-up"));

    const [guest] = await db.select().from(guests);
    expect(guest).toMatchObject({
      defaultPartySize: 12,
      favouriteLocationId: null,
    });
  });

  it("sends reminders unless the guest turns them off", async () => {
    await db.insert(guests).values(row);

    const [guest] = await db.select().from(guests);
    expect(guest).toMatchObject({
      reminderEmails: true,
      defaultPartySize: null,
      favouriteLocationId: null,
    });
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

/** Signs Alex up and confirms the email; returns the session's cookies. */
async function confirmedAlex() {
  await auth.api.signUpEmail({ body: alex });
  return verify(await verificationToken());
}

/** The token in the latest password reset email to `email`. */
async function resetToken(email = alex.email) {
  const rows = (await queued("password_reset")).filter(
    (row) => row.recipient === email,
  );
  const { url } = rows.at(-1)?.details as AccountEmailDetails;
  if (!url) throw new Error("No reset link.");
  const token = new URL(url).searchParams.get("token");
  if (!token) throw new Error("No token in the link.");
  return token;
}

/** Asks for a reset link for `email`; returns the token it carries. */
async function requestReset(email = alex.email) {
  await auth.api.requestPasswordReset({ body: { email } });
  return resetToken(email);
}

const newPassword = "a brand new password";

function resetPassword(token: string, password = newPassword) {
  return auth.api.resetPassword({ body: { newPassword: password, token } });
}

describe("resetting a forgotten password", () => {
  it("queues a link to /reset-password, for an account only, that works for 30 minutes", async () => {
    await confirmedAlex();

    await auth.api.requestPasswordReset({ body: { email: alex.email } });
    await auth.api.requestPasswordReset({
      body: { email: "nobody@example.com" },
    });

    expect(await queued("password_reset")).toMatchObject([
      {
        recipient: "alex@example.com",
        bookingId: null,
        details: {
          name: "Alex Doe",
          url: expect.stringMatching(
            /^https:\/\/hearthwick\.example\/reset-password\?token=\w+$/,
          ),
        },
      },
    ]);
    const token = await resetToken();
    const [row] = await db
      .select()
      .from(guestVerifications)
      .where(eq(guestVerifications.identifier, `reset-password:${token}`));
    const minutes = (row.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(PASSWORD_RESET_LINK_MINUTES - 0.5);
    expect(minutes).toBeLessThanOrEqual(PASSWORD_RESET_LINK_MINUTES);
  });

  it("finds whose token it is, for signing them in after", async () => {
    await confirmedAlex();
    const token = await requestReset();

    expect(await emailForResetToken(auth, token)).toBe("alex@example.com");
    expect(await emailForResetToken(auth, "not-a-token")).toBeNull();
  });

  it("sets the new password and ends every session", async () => {
    const first = await confirmedAlex();
    const second = await signIn();

    await resetPassword(await requestReset());

    expect(await auth.api.getSession({ headers: first })).toBeNull();
    expect(await auth.api.getSession({ headers: second })).toBeNull();
    expect(await db.$count(guestSessions)).toBe(0);
    expect(errorCode(await failureOf(signIn()))).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
    const session = await auth.api.getSession({
      headers: await signIn(alex.email, newPassword),
    });
    expect(session?.user.email).toBe("alex@example.com");
  });

  it("works only once", async () => {
    await confirmedAlex();
    const token = await requestReset();
    await resetPassword(token);

    const again = await failureOf(resetPassword(token, "yet another password"));

    expect(errorCode(again)).toBe("INVALID_TOKEN");
    expect(await emailForResetToken(auth, token)).toBeNull();
    await signIn(alex.email, newPassword);
  });

  it("refuses a token that has expired, leaving the password as it was", async () => {
    await confirmedAlex();
    const token = await requestReset();
    await db
      .update(guestVerifications)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(guestVerifications.identifier, `reset-password:${token}`));

    const error = await failureOf(resetPassword(token));

    expect(errorCode(error)).toBe("INVALID_TOKEN");
    expect(await emailForResetToken(auth, token)).toBeNull();
    await signIn();
  });

  it("confirms the email of an account that hadn't been, so the guest can sign in", async () => {
    await auth.api.signUpEmail({ body: alex });

    await resetPassword(await requestReset());

    const [guest] = await db.select().from(guests);
    expect(guest.emailVerified).toBe(true);
    await signIn(alex.email, newPassword);
  });

  it("keeps no usable link in the outbox once the email is sent", async () => {
    await confirmedAlex();
    const token = await requestReset();
    const mailer = createMemoryMailer();

    await sendDueEmails(db, mailer, {
      siteUrl: new URL("https://hearthwick.example"),
      // Both were queued a moment ago, by PostgreSQL's finer clock: a second
      // later they are certainly due.
      now: () => new Date(Date.now() + 1000),
    });

    // The verification email and the reset email.
    expect(mailer.sent).toHaveLength(2);
    expect(mailer.sent.map((sent) => sent.text).join("\n")).toContain(
      `reset-password?token=${token}`,
    );
    const [email] = await queued("password_reset");
    expect(email.status).toBe("sent");
    expect((email.details as AccountEmailDetails).url).toBeNull();
  });
});

describe("changing the password", () => {
  const change = (headers: Headers, currentPassword = alex.password) =>
    auth.api.changePassword({
      body: { currentPassword, newPassword, revokeOtherSessions: true },
      headers,
      returnHeaders: true,
    });

  it("needs the current password", async () => {
    const here = await confirmedAlex();

    const error = await failureOf(change(here, "not the password"));

    expect(errorCode(error)).toBe("INVALID_PASSWORD");
    await signIn();
  });

  it("ends every other session, and gives this browser a new one", async () => {
    const here = await confirmedAlex();
    const elsewhere = await signIn();

    const { headers } = await change(here);

    expect(await auth.api.getSession({ headers: elsewhere })).toBeNull();
    const renewed = await auth.api.getSession({
      headers: cookiesFrom(headers),
    });
    expect(renewed?.user.email).toBe("alex@example.com");
    expect(await db.$count(guestSessions)).toBe(1);
    expect(errorCode(await failureOf(signIn()))).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
    await signIn(alex.email, newPassword);
  });
});

describe("signing out everywhere", () => {
  it("ends every one of the guest's sessions, and nobody else's", async () => {
    const here = await confirmedAlex();
    await signIn();
    await auth.api.signUpEmail({
      body: { ...alex, email: "sam@example.com" },
    });
    const sam = await verify(await verificationToken("sam@example.com"));

    const { headers } = await auth.api.revokeSessions({
      headers: here,
      returnHeaders: true,
    });

    expect(await auth.api.getSession({ headers: here })).toBeNull();
    // And clears this browser's cookie, so the proxy stops counting it as
    // signed in.
    expect(headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^hw-guest\.session_token=;.*Max-Age=0/i),
    );
    expect(await db.$count(guestSessions)).toBe(1);
    expect(await auth.api.getSession({ headers: sam })).not.toBeNull();
  });
});

describe("deleting an account", () => {
  const remove = (headers: Headers, password = alex.password) =>
    auth.api.deleteUser({ body: { password }, headers });

  it("needs the password", async () => {
    const here = await confirmedAlex();

    const error = await failureOf(remove(here, "not the password"));

    expect(errorCode(error)).toBe("INVALID_PASSWORD");
    expect(await db.$count(guests)).toBe(1);
  });

  it("removes the guest, their sessions and credentials, but keeps their bookings", async () => {
    await seed(db);
    const [table] = await db.select().from(diningTables).limit(1);
    await db.insert(bookings).values({
      locationId: table.locationId,
      tableId: table.id,
      serviceDate: "2026-12-04",
      startTime: "19:00",
      endTime: "21:00",
      partySize: 2,
      status: "confirmed",
      guestName: "Alex Doe",
      guestEmail: "alex@example.com",
      guestPhone: "416 555 0199",
      reference: "7K3Q9P",
      confirmedAt: new Date(),
    });
    const here = await confirmedAlex();
    await signIn();

    await remove(here);

    expect(await db.$count(guests)).toBe(0);
    expect(await db.$count(guestSessions)).toBe(0);
    expect(await db.$count(guestAccounts)).toBe(0);
    expect(await db.select().from(bookings)).toMatchObject([
      { reference: "7K3Q9P", status: "confirmed", guestEmail: alex.email },
    ]);
    expect(errorCode(await failureOf(signIn()))).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
  });
});

describe("updateGuestProfile", () => {
  it("changes that guest's name and phone, and nobody else's", async () => {
    const here = await confirmedAlex();
    await auth.api.signUpEmail({
      body: { ...alex, email: "sam@example.com", name: "Sam Lee" },
    });
    const session = await auth.api.getSession({ headers: here });

    await updateGuestProfile(db, session!.user.id, {
      name: "Alex Dee",
      phone: "416 555 0199",
    });

    const rows = await db
      .select({ email: guests.email, name: guests.name, phone: guests.phone })
      .from(guests)
      .orderBy(asc(guests.email));
    expect(rows).toEqual([
      { email: "alex@example.com", name: "Alex Dee", phone: "416 555 0199" },
      { email: "sam@example.com", name: "Sam Lee", phone: null },
    ]);
    // Sessions read the guest afresh.
    const after = await auth.api.getSession({ headers: here });
    expect(after?.user).toMatchObject({
      name: "Alex Dee",
      phone: "416 555 0199",
    });
  });
});

describe("updateGuestPreferences", () => {
  it("changes that guest's preferences, and nobody else's", async () => {
    const here = await confirmedAlex();
    await auth.api.signUpEmail({
      body: { ...alex, email: "sam@example.com", name: "Sam Lee" },
    });
    await seed(db);
    const session = await auth.api.getSession({ headers: here });
    expect(session?.user).toMatchObject({ reminderEmails: true });

    await updateGuestPreferences(db, session!.user.id, {
      reminderEmails: false,
      defaultPartySize: 4,
      favouriteLocationId: "riverside",
    });

    const rows = await db
      .select({
        email: guests.email,
        reminderEmails: guests.reminderEmails,
        defaultPartySize: guests.defaultPartySize,
        favouriteLocationId: guests.favouriteLocationId,
      })
      .from(guests)
      .orderBy(asc(guests.email));
    expect(rows).toEqual([
      {
        email: "alex@example.com",
        reminderEmails: false,
        defaultPartySize: 4,
        favouriteLocationId: "riverside",
      },
      {
        email: "sam@example.com",
        reminderEmails: true,
        defaultPartySize: null,
        favouriteLocationId: null,
      },
    ]);
    // Sessions read the guest afresh, so the booking form gets them.
    const after = await auth.api.getSession({ headers: here });
    expect(after?.user).toMatchObject({
      reminderEmails: false,
      defaultPartySize: 4,
      favouriteLocationId: "riverside",
    });
  });
});
