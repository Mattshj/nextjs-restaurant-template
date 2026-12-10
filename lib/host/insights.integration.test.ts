import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createStaffAuth } from "@/lib/auth/config";
import { ManagersOnlyError } from "@/lib/auth/rules";
import { createStaffMember } from "@/lib/auth/staff-accounts";
import { seed } from "@/lib/db/seed";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

/*
 * The role check, end to end: real staff accounts and sessions, read from
 * the request's cookie by the app's own data access layer, as a page or a
 * Server Action would.
 */

// Next.js resolves these itself; here they're the request and its answers.
vi.mock("server-only", () => ({}));
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
  cookies: async () => ({ get: () => undefined, getAll: () => [], set() {} }),
}));
class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
// The app's database is the test database.
vi.mock("@/lib/db", () => ({ getDb: () => db }));

const { db, close } = connectTestDb();

const SECRET = "integration-test-secret-integration-test-secret";
const BASE_URL = "http://localhost:3000";
const PASSWORD = "correct horse battery";

/** Signs in and returns the cookie header a browser would send back. */
async function cookieFor(email: string) {
  const auth = createStaffAuth(db, { baseURL: BASE_URL, secret: SECRET });
  const { headers } = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return new Headers({ cookie });
}

let getInsights: typeof import("./index").getInsights;
let requireManager: typeof import("@/lib/auth").requireManager;

beforeAll(async () => {
  // The app's auth reads these when it's first used.
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
  ({ getInsights } = await import("./index"));
  ({ requireManager } = await import("@/lib/auth"));

  await truncateAll(db);
  await seed(db);
  const auth = createStaffAuth(db, { baseURL: BASE_URL, secret: SECRET });
  for (const [name, email, role] of [
    ["Sam Host", "sam@example.com", "host"],
    ["Morgan Manager", "morgan@example.com", "manager"],
  ] as const) {
    await createStaffMember(db, auth, {
      name,
      email,
      role,
      password: PASSWORD,
    });
  }
});

beforeEach(() => {
  requestHeaders = new Headers();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await close();
});

describe("manager insights access", () => {
  it("gives a manager their location's insights", async () => {
    requestHeaders = await cookieFor("morgan@example.com");

    expect(await requireManager()).toMatchObject({
      name: "Morgan Manager",
      role: "manager",
    });
    const insights = await getInsights({ location: "riverside" });
    expect(insights).toMatchObject({
      locationId: "riverside",
      rangeError: null,
      numbers: { covers: 0, noShowRate: null },
    });
    expect(insights.numbers.coversByDay).toHaveLength(28);
  });

  it("refuses a host, without sending them to sign in again", async () => {
    requestHeaders = await cookieFor("sam@example.com");

    await expect(requireManager()).rejects.toThrow(ManagersOnlyError);
    await expect(getInsights({})).rejects.toThrow(ManagersOnlyError);
  });

  it("sends someone without a session to staff sign-in", async () => {
    await expect(getInsights({})).rejects.toThrow(
      new Redirect("/staff/sign-in"),
    );
  });
});
