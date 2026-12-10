import { expect, test, type Page } from "@playwright/test";

import { TOO_LATE_FOR_WALK_IN_MESSAGE } from "@/lib/host/rules";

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

    await expect(page).toHaveURL(/\/staff\/sign-in$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Staff sign in" }),
    ).toBeVisible();
  });

  test("sign-in points guests to managing their booking instead", async ({
    page,
  }) => {
    await page.goto("/staff/sign-in");

    await expect(
      page.getByRole("main").getByRole("link", { name: "manage your booking" }),
    ).toHaveAttribute("href", "/manage-booking");
  });

  test("the footer links to staff sign-in", async ({ page }) => {
    await page.goto("/");

    await page
      .getByRole("navigation", { name: "Footer" })
      .getByRole("link", { name: "Staff sign in" })
      .click();

    await expect(page).toHaveURL(/\/staff\/sign-in$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Staff sign in" }),
    ).toBeVisible();
  });

  test("a wrong password is refused, keeping the email", async ({ page }) => {
    needsAccount();
    await page.goto("/staff/sign-in");

    await signIn(page, account.email, "not the password");

    const main = page.getByRole("main");
    await expect(main.getByRole("alert")).toHaveText(
      "That email and password don't match a staff account.",
    );
    await expect(main.getByLabel("Email")).toHaveValue(account.email);
    await expect(page).toHaveURL(/\/staff\/sign-in$/);
  });

  test("staff sign in to the dashboard and sign out again", async ({
    page,
  }) => {
    needsAccount();
    await page.goto("/staff/sign-in");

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
    await expect(page).toHaveURL(/\/staff\/sign-in$/);

    await page.goto("/host");
    await expect(page).toHaveURL(/\/staff\/sign-in$/);
  });

  test("hosts seat a walk-in and remove it again", async ({
    page,
  }, testInfo) => {
    needsAccount();
    // Each browser project runs this against the same database at once,
    // and a retry mustn't find the walk-in a failed attempt left behind.
    const name = `E2E ${testInfo.project.name} ${testInfo.retry}`;
    await page.goto("/staff/sign-in");
    await signIn(page, account.email, account.password);
    await expect(page).toHaveURL(/\/host$/);

    // Old Town, so the other test still finds Downtown empty. The form is
    // server-rendered, so what's typed before hydration is kept.
    await page.goto("/host?location=old-town");
    const main = page.getByRole("main");
    const walkIns = main.getByRole("region", { name: "Seat a walk-in" });
    await walkIns.getByLabel(/Name/).fill(name);
    await walkIns.getByRole("button", { name: "Seat walk-in" }).click();

    const outcome = walkIns.getByRole("status").or(walkIns.getByRole("alert"));
    await expect(outcome).toBeVisible();
    test.skip(
      (await outcome.textContent()) === TOO_LATE_FOR_WALK_IN_MESSAGE,
      "Too close to midnight at the location to seat a walk-in.",
    );
    await expect(outcome).toHaveText(/^Seated at T\d+ until /);

    const removeButton = { name: `Remove ${name}` };
    const remove = main.getByRole("button", removeButton);
    await expect(remove).toHaveCount(1);
    // `has` is matched inside each row, so it can't start from `main`.
    const row = main
      .getByRole("row")
      .filter({ has: page.getByRole("button", removeButton) });
    await expect(row.getByText("Seated", { exact: true })).toBeVisible();
    await expect(row.getByText("Walk-in", { exact: true })).toBeVisible();

    await remove.click();
    await expect(remove).toHaveCount(0);
  });
});
