import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { staff, staffAccounts, staffSessions } from "@/lib/db/schema";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { createStaffAuth } from "./config";
import { STAFF_SESSION_HOURS } from "./rules";
import { createStaffMember } from "./staff-accounts";

const { db, close } = connectTestDb();

const auth = createStaffAuth(db, {
  baseURL: "http://localhost:3000",
  secret: "integration-test-secret-integration-test-secret",
});

const sam = {
  name: "Sam Host",
  email: "Sam@Example.com",
  role: "host" as const,
  password: "correct horse battery",
};

/** Signs in and returns the cookie header a browser would send back. */
async function signIn(email: string, password: string) {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return new Headers({ cookie });
}

/** The error a call rejects with, so tests can compare two of them. */
async function failureOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return error;
  }
  throw new Error("Expected the call to fail.");
}

beforeEach(async () => {
  await truncateAll(db);
});

afterAll(async () => {
  await close();
});

describe("createStaffMember", () => {
  it("stores the email in lower case and only a hash of the password", async () => {
    const member = await createStaffMember(db, auth, sam);

    expect(member).toEqual({
      id: expect.any(String),
      name: "Sam Host",
      email: "sam@example.com",
      role: "host",
    });
    const [account] = await db
      .select()
      .from(staffAccounts)
      .where(eq(staffAccounts.userId, member.id));
    expect(account).toMatchObject({
      providerId: "credential",
      accountId: member.id,
    });
    expect(account.password).not.toContain(sam.password);
  });

  it("refuses a second account for the same email, in any case", async () => {
    await createStaffMember(db, auth, sam);

    await expect(
      createStaffMember(db, auth, { ...sam, email: "SAM@example.com" }),
    ).rejects.toThrow("sam@example.com already has a staff account.");
    expect(await db.$count(staff)).toBe(1);
  });
});

describe("signing in", () => {
  it("starts a session that identifies the staff member and their role", async () => {
    const member = await createStaffMember(db, auth, sam);

    const cookie = await signIn("sam@example.com", sam.password);
    const session = await auth.api.getSession({ headers: cookie });

    expect(session?.user).toMatchObject({
      id: member.id,
      name: "Sam Host",
      role: "host",
    });
    const [row] = await db
      .select()
      .from(staffSessions)
      .where(eq(staffSessions.userId, member.id));
    // No IP address is kept, in line with lib/client-key.ts. With IP
    // tracking off, Better Auth writes an empty string.
    expect(row.ipAddress).toBeFalsy();
    const hours = (row.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(STAFF_SESSION_HOURS - 0.1);
    expect(hours).toBeLessThanOrEqual(STAFF_SESSION_HOURS);
  });

  it("fails the same way for a wrong password and an unknown email", async () => {
    await createStaffMember(db, auth, sam);

    const wrongPassword = await failureOf(
      auth.api.signInEmail({
        body: { email: "sam@example.com", password: "not the password" },
      }),
    );
    const unknownEmail = await failureOf(
      auth.api.signInEmail({
        body: { email: "nobody@example.com", password: sam.password },
      }),
    );

    for (const error of [wrongPassword, unknownEmail]) {
      expect(error).toBeInstanceOf(APIError);
      expect((error as APIError).statusCode).toBe(401);
    }
    expect((wrongPassword as APIError).message).toBe(
      (unknownEmail as APIError).message,
    );
    expect(await db.$count(staffSessions)).toBe(0);
  });

  it("has no public sign-up", async () => {
    await expect(
      auth.api.signUpEmail({
        body: {
          name: "Mallory",
          email: "mallory@example.com",
          password: "a long enough password",
        },
      }),
    ).rejects.toBeInstanceOf(APIError);
    expect(await db.$count(staff)).toBe(0);
  });

  it("ignores a forged cookie", async () => {
    await createStaffMember(db, auth, sam);

    const session = await auth.api.getSession({
      headers: new Headers({
        cookie: "better-auth.session_token=forged.value",
      }),
    });

    expect(session).toBeNull();
  });
});

describe("signing out", () => {
  it("deletes the session, so the cookie no longer works", async () => {
    await createStaffMember(db, auth, sam);
    const cookie = await signIn("sam@example.com", sam.password);

    await auth.api.signOut({ headers: cookie });

    expect(await db.$count(staffSessions)).toBe(0);
    expect(await auth.api.getSession({ headers: cookie })).toBeNull();
  });

  it("happens everywhere when the staff member is removed", async () => {
    const member = await createStaffMember(db, auth, sam);
    const cookie = await signIn("sam@example.com", sam.password);

    await db.delete(staff).where(eq(staff.id, member.id));

    expect(await db.$count(staffSessions)).toBe(0);
    expect(await db.$count(staffAccounts)).toBe(0);
    expect(await auth.api.getSession({ headers: cookie })).toBeNull();
  });
});

describe("staff constraints", () => {
  it("only allows the host and manager roles", async () => {
    await expect(
      db.insert(staff).values({
        name: "Pat",
        email: "pat@example.com",
        role: "owner" as "host",
      }),
    ).rejects.toThrow();
  });

  it("only stores emails in lower case", async () => {
    await expect(
      db.insert(staff).values({ name: "Pat", email: "Pat@example.com" }),
    ).rejects.toThrow();
  });
});
