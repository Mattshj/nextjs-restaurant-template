import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { format, isMonday } from "date-fns";
import postgres from "postgres";

import { CHECK_INBOX_MESSAGE } from "@/lib/accounts/rules";

import { asOwnClient, bookingDay, chooseDate } from "./helpers";

test.beforeEach(asOwnClient);

/*
 * Guest accounts need the server's database. CI's e2e job has PostgreSQL
 * and sets DATABASE_URL; without it (no local PostgreSQL) these tests are
 * skipped, apart from those that never reach the database.
 */
const databaseUrl = process.env.DATABASE_URL;
const needsDatabase = () =>
  test.skip(!databaseUrl, "Needs PostgreSQL (see CI).");

const password = "correct horse battery";

/**
 * An email no other test uses: the three browser projects run at once
 * against one database, and a retry mustn't find an earlier attempt's
 * account.
 */
function uniqueEmail(testInfo: TestInfo, label: string) {
  return `e2e-${label}-${testInfo.project.name}-${testInfo.retry}-${Date.now()}@example.com`;
}

/**
 * The link in the latest verification email to `email`, read from the
 * outbox as the worker would send it.
 */
async function verificationLink(email: string) {
  const sql = postgres(databaseUrl ?? "", { onnotice: () => {} });
  try {
    const [row] = await sql<{ url: string | null }[]>`
      select details->>'url' as url from email_outbox
      where kind = 'account_verification' and recipient = ${email}
      order by created_at desc limit 1`;
    if (!row?.url) throw new Error(`No verification email to ${email}.`);
    return new URL(row.url);
  } finally {
    await sql.end();
  }
}

async function signUp(page: Page, email: string) {
  await page.goto("/sign-up");
  const main = page.getByRole("main");
  await main.getByLabel("Name").fill("Alex Doe");
  await main.getByLabel("Email").fill(email);
  await main.getByLabel("Password").fill(password);
  await main.getByRole("button", { name: "Create account" }).click();
}

test.describe("guest accounts", () => {
  test("the header's sign-in link is for guests", async ({ page }) => {
    await page.goto("/");

    // Below `lg` it's inside the menu, so check where it leads.
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", {
          name: "Sign in",
          exact: true,
          includeHidden: true,
        })
        .first(),
    ).toHaveAttribute("href", "/sign-in");

    await page.goto("/sign-in");
    await expect(
      page.getByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("link", { name: "Create an account" }),
    ).toHaveAttribute("href", "/sign-up");
  });

  test("the account page sends visitors without a session to sign in", async ({
    page,
  }) => {
    await page.goto("/account");

    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("a confirm link only asks to confirm until the button is pressed", async ({
    page,
  }) => {
    needsDatabase();
    await page.goto("/verify-email?token=not-a-real-token");
    const main = page.getByRole("main");

    await expect(
      main.getByRole("button", { name: "Confirm my email" }),
    ).toBeVisible();
    await main.getByRole("button", { name: "Confirm my email" }).click();
    await expect(main.getByRole("alert")).toHaveText(
      "That link has expired or isn't valid. Ask for a new one below.",
    );
  });

  test("signing up says to check your inbox, even for an email with an account", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = uniqueEmail(testInfo, "twice");

    await signUp(page, email);
    const status = page.getByRole("main").getByRole("status");
    await expect(status).toHaveText(CHECK_INBOX_MESSAGE);
    const first = await page.getByRole("main").innerText();

    await signUp(page, email);
    await expect(status).toHaveText(CHECK_INBOX_MESSAGE);
    expect(await page.getByRole("main").innerText()).toBe(first);
  });

  test("guests sign up, confirm their email, sign out and sign in again", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = uniqueEmail(testInfo, "flow");
    const main = page.getByRole("main");

    await signUp(page, email);
    await expect(main.getByRole("status")).toHaveText(CHECK_INBOX_MESSAGE);

    // Not yet: the email isn't confirmed.
    await page.goto("/sign-in");
    await main.getByLabel("Email").fill(email);
    await main.getByLabel("Password").fill(password);
    await main.getByRole("button", { name: "Sign in" }).click();
    await expect(main.getByRole("alert")).toContainText(
      "Confirm your email first.",
    );

    // Opening the link alone confirms nothing; the button does.
    const link = await verificationLink(email);
    await page.goto(`/verify-email${link.search}`);
    await main.getByRole("button", { name: "Confirm my email" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(main.getByText("Signed in as Alex Doe")).toBeVisible();

    await main.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/sign-in$/);

    await main.getByLabel("Email").fill(email);
    await main.getByLabel("Password").fill(password);
    await main.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);

    // Signed in, the sign-in page goes straight to the account.
    await page.goto("/sign-in");
    await expect(page).toHaveURL(/\/account$/);
  });

  test("a guest's account lists the bookings made with their email", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = uniqueEmail(testInfo, "bookings");
    const main = page.getByRole("main");

    // Old Town, which no other test books, on a day it's open (it closes
    // on Mondays).
    const day = isMonday(bookingDay(0)) ? bookingDay(1) : bookingDay(0);
    await page.goto("/?location=old-town#book");
    const panel = page.locator("#book");
    await chooseDate(page, day);
    await panel.getByRole("button", { name: "Find a table" }).click();
    await panel.getByRole("radio").first().click();
    const details = panel.getByRole("form", { name: "Your details" });
    await details.getByLabel("Name").fill("Alex Doe");
    await details.getByLabel("Email").fill(email.toUpperCase());
    await details.getByLabel("Phone").fill("416 555 0199");
    await details.getByRole("button", { name: "Confirm booking" }).click();
    const reference = await panel
      .getByText(/^HW-[2-9A-HJ-NP-Z]{6}$/)
      .innerText();

    // An account made afterwards, with the same email in another case,
    // finds the booking once the email is confirmed.
    await signUp(page, email);
    await expect(main.getByRole("status")).toHaveText(CHECK_INBOX_MESSAGE);
    const link = await verificationLink(email);
    await page.goto(`/verify-email${link.search}`);
    await main.getByRole("button", { name: "Confirm my email" }).click();
    await expect(page).toHaveURL(/\/account$/);

    // Below `lg` the header link is inside the menu, so check where it leads.
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", {
          name: "Your account",
          exact: true,
          includeHidden: true,
        })
        .first(),
    ).toHaveAttribute("href", "/account");

    const upcoming = main.getByRole("region", { name: "Upcoming" });
    const booking = upcoming.getByRole("article", {
      name: `Old Town · ${format(day, "EEEE d MMMM yyyy")}`,
    });
    await expect(booking.getByText(reference, { exact: true })).toBeVisible();
    await expect(booking.getByText("Confirmed", { exact: true })).toBeVisible();

    await booking
      .getByRole("button", { name: `Cancel booking ${reference}` })
      .click();
    await booking.getByRole("button", { name: "Yes, cancel booking" }).click();

    const earlier = main.getByRole("region", { name: "Past and cancelled" });
    await expect(
      earlier.getByText(
        "Your booking has been cancelled and the table released.",
      ),
    ).toBeVisible();
    await expect(earlier.getByText(reference, { exact: true })).toBeVisible();
    await expect(upcoming.getByText("Nothing coming up.")).toBeVisible();

    // The server agrees.
    await page.reload();
    await expect(
      main
        .getByRole("region", { name: "Past and cancelled" })
        .getByText("Cancelled", { exact: true }),
    ).toBeVisible();
  });
});
