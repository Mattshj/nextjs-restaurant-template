import { describe, expect, it } from "vitest";

import { siteLink } from "./site-link";

describe("siteLink", () => {
  it.each([
    [
      "https://hearthwick.example",
      "sign-in",
      "https://hearthwick.example/sign-in",
    ],
    [
      "https://hearthwick.example/",
      "sign-in",
      "https://hearthwick.example/sign-in",
    ],
    [
      "https://example.com/hearthwick",
      "sign-in",
      "https://example.com/hearthwick/sign-in",
    ],
    ["https://example.com/hearthwick/", ".", "https://example.com/hearthwick/"],
  ])("resolves %s + %s", (site, path, expected) => {
    expect(siteLink(new URL(site), path)).toBe(expected);
  });
});
