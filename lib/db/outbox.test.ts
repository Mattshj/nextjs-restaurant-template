import { describe, expect, it } from "vitest";

import { retryDelaySeconds } from "./outbox";

describe("retryDelaySeconds", () => {
  it("waits 30 seconds after the first failure, doubling each time", () => {
    expect([1, 2, 3, 4, 5].map(retryDelaySeconds)).toEqual([
      30, 60, 120, 240, 480,
    ]);
  });

  it("never waits more than an hour", () => {
    expect(retryDelaySeconds(20)).toBe(60 * 60);
  });
});
