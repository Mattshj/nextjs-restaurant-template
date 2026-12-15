import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

/*
 * These forms can't answer without JavaScript (see
 * components/submit-button.tsx), so they must say so, not leave a blank page.
 */
for (const { path, button } of [
  { path: "/sign-in", button: "Sign in" },
  { path: "/sign-up", button: "Create account" },
  { path: "/forgot-password", button: "Email me a link" },
  { path: "/staff/sign-in", button: "Sign in" },
]) {
  test(`${path} says it needs JavaScript`, async ({ page }) => {
    await page.goto(path);
    const main = page.getByRole("main");

    await expect(main.getByRole("button", { name: button })).toBeDisabled();
    // Playwright's text search skips <noscript>.
    await expect(main.locator("noscript p")).toBeVisible();
    await expect(main.locator("noscript p")).toContainText("needs JavaScript");
  });
}
