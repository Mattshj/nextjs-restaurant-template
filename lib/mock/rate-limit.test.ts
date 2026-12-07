import { describe, expect, it } from "vitest";

import { createMemoryRateLimiter } from "./rate-limit";

function limiterAt(clock: { now: Date }) {
  return createMemoryRateLimiter({
    limit: 3,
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

describe("createMemoryRateLimiter", () => {
  it("allows the limit, then refuses until the window ends", async () => {
    const clock = { now: new Date(2026, 10, 25, 12, 0) };
    const limiter = limiterAt(clock);

    expect(await attempts(limiter, "a", 5)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);

    clock.now = new Date(2026, 10, 25, 12, 9, 59);
    expect(await limiter.consume("a")).toBe(false);
    clock.now = new Date(2026, 10, 25, 12, 10);
    expect(await limiter.consume("a")).toBe(true);
  });

  it("counts each key separately", async () => {
    const limiter = limiterAt({ now: new Date(2026, 10, 25, 12, 0) });

    await attempts(limiter, "a", 3);

    expect(await limiter.consume("a")).toBe(false);
    expect(await limiter.consume("b")).toBe(true);
  });
});
