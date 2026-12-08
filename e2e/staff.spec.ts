import { expect, test, type Page } from "@playwright/test";

import { asOwnClient } from "./helpers";

test.beforeEach(asOwnClient);

/**
 * A staff account in the server's database. CI creates it with
 * `pnpm staff:create` and sets these variables; without them (no local
 * PostgreSQL) the tests that sign in are skipped.
 */
const account = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
  name: process.env.E2E_STAFF_NAME ?? "",
};
const needsAccount = () =>
  test.skip(!account.email, "Needs a staff account in PostgreSQL (see CI).");

// The form posts to a Server Action, so it works even before hydration.
async function signIn(page: Page, email: string, password: string) {
  const main = page.getByRole("main");
  await main.getByLabel("Email").fill(email);
  await main.getByLabel("Password").fill(password);
  await main.getByRole("button", { name: "Sign in" }).click();
}

test.describe("staff sign-in", () => {
  test("the dashboard sends visitors without a session to sign in", async ({
    page,
  }) => {
    await page.goto("/host");

    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Staff sign in" }),
    ).toBeVisible();
  });

  test("sign-in points guests to managing their booking instead", async ({
    page,
  }) => {
    await page.goto("/sign-in");

    await expect(
      page.getByRole("main").getByRole("link", { name: "manage your booking" }),
    ).toHaveAttribute("href", "/manage-booking");
  });

  test("a wrong password is refused, keeping the email", async ({ page }) => {
    needsAccount();
    await page.goto("/sign-in");

    await signIn(page, account.email, "not the password");

    const main = page.getByRole("main");
    await expect(main.getByRole("alert")).toHaveText(
      "That email and password don't match a staff account.",
    );
    await expect(main.getByLabel("Email")).toHaveValue(account.email);
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("staff sign in to the dashboard and sign out again", async ({
    page,
  }) => {
    needsAccount();
    await page.goto("/sign-in");

    await signIn(page, account.email, account.password);

    await expect(page).toHaveURL(/\/host$/);
    await expect(page.getByText(`Signed in as ${account.name}`)).toBeVisible();
    // Today at the default location. The e2e database has no bookings
    // (bookings go to the in-memory mock), so the sheet is empty.
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 2, name: /^Downtown · / }),
    ).toBeVisible();
    await expect(main.getByText("Today", { exact: true })).toBeVisible();
    await expect(main.getByText("No bookings for this day yet.")).toBeVisible();

    await main
      .getByRole("navigation", { name: "Locations" })
      .getByRole("link", { name: "Riverside" })
      .click();
    await expect(page).toHaveURL(/\/host\?location=riverside&date=/);
    await expect(
      main.getByRole("heading", { level: 2, name: /^Riverside · / }),
    ).toBeVisible();
    await main.getByRole("link", { name: "Next day" }).click();
    await expect(main.getByRole("link", { name: "Today" })).toBeVisible();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);

    await page.goto("/host");
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});
