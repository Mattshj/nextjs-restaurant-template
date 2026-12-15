import { expect, test } from "@playwright/test";

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Every link is in the page at any size.",
  );
});

/**
 * Walks the public site from the homepage: every internal link on every
 * page it reaches must open, and a link to part of a page must have
 * something to land on. Pages that need a session redirect to sign-in,
 * which counts as opening.
 */
test("every link on the public site leads somewhere", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const toVisit = ["/"];
  const visited = new Set<string>();
  const anchors = new Map<string, string>();
  const broken: string[] = [];

  while (toVisit.length > 0) {
    const path = toVisit.pop()!;
    if (visited.has(path)) continue;
    visited.add(path);

    const response = await page.goto(path);
    if (!response?.ok()) {
      broken.push(`${path} (${response?.status()})`);
      continue;
    }
    for (const href of await page
      .locator("a[href]")
      .evaluateAll((links) =>
        links.map((link) => (link as HTMLAnchorElement).href),
      )) {
      const url = new URL(href);
      if (url.origin !== new URL(baseURL!).origin) continue;
      if (url.hash) anchors.set(`${url.pathname}${url.hash}`, path);
      toVisit.push(url.pathname);
    }
  }

  for (const [target, from] of anchors) {
    const [path, id] = target.split("#");
    if (new URL(page.url()).pathname !== path) await page.goto(path);
    if ((await page.locator(`[id="${id}"]`).count()) === 0) {
      broken.push(`${target} (no such section, linked from ${from})`);
    }
  }

  expect(broken).toEqual([]);
  // The walk really reached the site, not just the homepage.
  for (const path of ["/menu", "/order", "/private-dining", "/sign-up"]) {
    expect([...visited]).toContain(path);
  }
});
