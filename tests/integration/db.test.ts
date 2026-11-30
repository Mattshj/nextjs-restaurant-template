import { describe, expect, it } from "vitest";

import { assertTestDatabase } from "./db";

describe("assertTestDatabase", () => {
  it("accepts a database whose name ends in _test", () => {
    expect(() =>
      assertTestDatabase("postgres://user:pw@localhost:5432/hearthwick_test"),
    ).not.toThrow();
  });

  it.each([
    ["postgres://user:pw@localhost:5432/hearthwick"],
    ["postgres://user:pw@localhost:5432/test_hearthwick"],
  ])("refuses %s so development data can't be wiped", (url) => {
    expect(() => assertTestDatabase(url)).toThrow(/_test/);
  });
});
