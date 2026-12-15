import { parseEnv } from "node:util";

import { describe, expect, it } from "vitest";

import { localEnvFile } from "./local";

describe("localEnvFile", () => {
  it("points the site and the tests at separate local databases", () => {
    const env = parseEnv(localEnvFile(() => "secret"));

    expect(env.DATABASE_URL).toBe(
      "postgres://hearthwick:hearthwick@localhost:5433/hearthwick",
    );
    // The integration setup refuses any other ending.
    expect(env.TEST_DATABASE_URL).toMatch(/_test$/);
  });

  it("gives each secret its own value", () => {
    let calls = 0;
    const env = parseEnv(localEnvFile(() => `secret-${++calls}`));

    expect(env.CLIENT_KEY_SECRET).toBe("secret-1");
    expect(env.BETTER_AUTH_SECRET).toBe("secret-2");
  });
});
