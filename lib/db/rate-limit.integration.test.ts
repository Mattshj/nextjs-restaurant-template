import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { connectTestDb } from "@/tests/integration/db";

import { createDatabaseRateLimiter } from "./rate-limit";
import { rateLimits } from "./schema";

const { db, close } = connectTestDb();

const NOON = new Date("2026-12-01T17:00:00Z");

function limiterAt(clock: { now: Date }, limit = 3) {
  return createDatabaseRateLimiter(db, {
    name: "test",
    limit,
    windowMinutes: 10,
    now: () => clock.now,
  });
}

async function attempts(
  limiter: ReturnType<typeof limiterAt>,
  key: string,
  count: number,
) {
  const results: boolean[] = [];
  for (let i = 0; i < count; i++) results.push(await limiter.consume(key));
  return results;
}

beforeEach(async () => {
  await db.delete(rateLimits);
});

afterAll(async () => {
  await close();
});

describe("createDatabaseRateLimiter", () => {
  it("allows the limit, then refuses until the window ends", async () => {
    const clock = { now: NOON };
    const limiter = limiterAt(clock);

    expect(await attempts(limiter, "a", 5)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);

    clock.now = new Date("2026-12-01T17:09:59Z");
    expect(await limiter.consume("a")).toBe(false);
    clock.now = new Date("2026-12-01T17:10:00Z");
    expect(await limiter.consume("a")).toBe(true);
  });

  it("counts each key, and each limiter name, separately", async () => {
    const clock = { now: NOON };
    await attempts(limiterAt(clock), "a", 3);

    expect(await limiterAt(clock).consume("a")).toBe(false);
    expect(await limiterAt(clock).consume("b")).toBe(true);
    const other = createDatabaseRateLimiter(db, {
      name: "other",
      limit: 3,
      windowMinutes: 10,
      now: () => NOON,
    });
    expect(await other.consume("a")).toBe(true);
  });

  it("loses no attempt when many arrive at once", async () => {
    const limiter = limiterAt({ now: NOON }, 10);

    const results = await Promise.all(
      Array.from({ length: 25 }, () => limiter.consume("burst")),
    );

    expect(results.filter(Boolean)).toHaveLength(10);
    const [row] = await db.select().from(rateLimits);
    expect(row).toMatchObject({ key: "test:burst", attempts: 25 });
  });

  it("refuses a counter below one in the table itself", async () => {
    await expect(
      db
        .insert(rateLimits)
        .values({ key: "bad", windowStartedAt: NOON, attempts: 0 }),
    ).rejects.toThrow();
  });
});
