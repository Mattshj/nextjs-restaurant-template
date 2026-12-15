import { afterEach, describe, expect, it, vi } from "vitest";

import robots from "./robots";
import sitemap from "./sitemap";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sitemap", () => {
  it("lists every page under the configured site URL", () => {
    vi.stubEnv("SITE_URL", "https://hearthwick.example");

    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://hearthwick.example/",
      "https://hearthwick.example/menu",
      "https://hearthwick.example/order",
      "https://hearthwick.example/private-dining",
      "https://hearthwick.example/manage-booking",
      "https://hearthwick.example/manage-order",
      "https://hearthwick.example/gift-cards",
      "https://hearthwick.example/careers",
      "https://hearthwick.example/accessibility",
    ]);
  });
});

describe("robots", () => {
  it("allows crawling and points to the sitemap", () => {
    vi.stubEnv("SITE_URL", "https://hearthwick.example");

    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/" },
      sitemap: "https://hearthwick.example/sitemap.xml",
    });
  });
});
