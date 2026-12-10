import { readFileSync } from "node:fs";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { differenceInCalendarDays, format, isMonday } from "date-fns";
import postgres from "postgres";

import {
  CHECK_INBOX_MESSAGE,
  GUEST_INVALID_CREDENTIALS_MESSAGE,
  INVALID_RESET_LINK_MESSAGE,
  PREFERENCES_SAVED_MESSAGE,
  PROFILE_SAVED_MESSAGE,
  RESET_LINK_SENT_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
} from "@/lib/accounts/rules";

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
 * The link in the latest `kind` email to `email`, read from the outbox
 * as the worker would send it.
 */
async function linkInEmail(
  kind: "account_verification" | "password_reset",
  email: string,
) {
  const sql = postgres(databaseUrl ?? "", { onnotice: () => {} });
  try {
    const [row] = await sql<{ url: string | null }[]>`
      select details->>'url' as url from email_outbox
      where kind = ${kind} and recipient = ${email}
      order by created_at desc limit 1`;
    if (!row?.url) throw new Error(`No ${kind} email to ${email}.`);
    return new URL(row.url);
  } finally {
    await sql.end();
  }
}

const verificationLink = (email: string) =>
  linkInEmail("account_verification", email);

/** Signs up with `email` and confirms it, leaving the page signed in. */
async function signUpAndConfirm(page: Page, email: string) {
  await signUp(page, email);
  const main = page.getByRole("main");
  await expect(main.getByRole("status")).toHaveText(CHECK_INBOX_MESSAGE);
  const link = await verificationLink(email);
  await page.goto(`/verify-email${link.search}`);
  await main.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

async function signIn(page: Page, email: string, withPassword: string) {
  await page.goto("/sign-in");
  const main = page.getByRole("main");
  await main.getByLabel("Email").fill(email);
  await main.getByLabel("Password").fill(withPassword);
  await main.getByRole("button", { name: "Sign in" }).click();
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
    await panel.getByRole("button", { name: "More guests" }).click();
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

    // The overview: the booking is next, a few days off, and counted.
    const next = main.getByRole("region", { name: "Next booking" });
    await expect(next).toContainText(
      `In ${differenceInCalendarDays(day, new Date())} days`,
    );
    await expect(next).toContainText(
      `Old Town · ${format(day, "EEEE d MMMM yyyy")}`,
    );
    await expect(next).toContainText(`3 guests · ${reference}`);
    const glance = main.getByRole("region", { name: "At a glance" });
    await expect(glance.getByRole("definition")).toHaveText([
      "1",
      "0",
      format(new Date(), "MMMM yyyy"),
    ]);

    const tabs = main.getByRole("tablist", { name: "Your bookings" });
    await expect(tabs.getByRole("tab")).toHaveText([
      "Upcoming 1",
      "Past 0",
      "Cancelled 0",
    ]);
    const booking = main.getByRole("tabpanel").getByRole("article", {
      name: `Old Town · ${format(day, "EEEE d MMMM yyyy")}`,
    });
    await expect(booking.getByText(reference, { exact: true })).toBeVisible();
    await expect(booking.getByText("Confirmed", { exact: true })).toBeVisible();

    const download = page.waitForEvent("download");
    await booking
      .getByRole("button", {
        name: `Add booking ${reference} to your calendar`,
      })
      .click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(
      `hearthwick-${reference.slice(3).toLowerCase()}.ics`,
    );
    const calendar = readFileSync(await file.path(), "utf8");
    expect(calendar).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(calendar).toContain("SUMMARY:Table at Hearthwick Old Town");

    // Move it to the next time that day, from the account.
    await booking
      .getByRole("button", { name: `Change booking ${reference}` })
      .click();
    await booking.getByRole("button", { name: "Find times" }).click();
    // The first time is the booking's own; pick the next one.
    await booking.getByRole("radio").nth(1).click();
    await booking.getByRole("button", { name: "Save changes" }).click();
    await expect(
      booking.getByText("Your booking has been changed."),
    ).toBeVisible();

    // Its history has both, and opens from the keyboard.
    await booking.getByText("History", { exact: true }).focus();
    await page.keyboard.press("Enter");
    const history = booking.getByRole("list");
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history.getByRole("listitem").nth(0)).toContainText("Booked");
    await expect(history.getByRole("listitem").nth(1)).toContainText(
      /^Moved from .+ to .+·/,
    );

    await booking
      .getByRole("button", { name: `Cancel booking ${reference}` })
      .click();
    await booking.getByRole("button", { name: "Yes, cancel booking" }).click();

    // It moves to the Cancelled tab, with its notice, and the counts follow.
    await expect(page).toHaveURL(/\/account\?tab=cancelled$/);
    await expect(tabs.getByRole("tab", { selected: true })).toHaveText(
      "Cancelled 1",
    );
    await expect(
      booking.getByText(
        "Your booking has been cancelled and the table released.",
      ),
    ).toBeVisible();
    await expect(next.getByText("Nothing booked for now.")).toBeVisible();
    // Read again from the server.
    await expect(glance.getByRole("definition").first()).toHaveText("0");

    // The server agrees, keeps the tab, and has the whole history.
    await page.reload();
    await expect(tabs.getByRole("tab", { selected: true })).toHaveText(
      "Cancelled 1",
    );
    const cancelled = main.getByRole("tabpanel").getByRole("article");
    await expect(
      cancelled.getByText("Cancelled", { exact: true }),
    ).toBeVisible();
    await cancelled.getByText("History", { exact: true }).click();
    await expect(cancelled.getByRole("list").getByRole("listitem")).toHaveCount(
      3,
    );
    await expect(
      cancelled.getByRole("list").getByRole("listitem").nth(2),
    ).toContainText("Cancelled");

    // "Book again" opens the form with the same place and party, and the
    // signed-in guest's details are filled in.
    await main.getByRole("link", { name: "Book again at Old Town" }).click();
    await expect(page).toHaveURL(/\/\?location=old-town&party=3#book$/);
    await expect(panel.getByRole("combobox", { name: "Location" })).toHaveText(
      "Old Town",
    );
    await expect(panel.getByText("3 guests", { exact: true })).toBeVisible();
    await chooseDate(page, day);
    await panel.getByRole("button", { name: "Find a table" }).click();
    await panel.getByRole("radio").first().click();
    await expect(details.getByLabel("Name")).toHaveValue("Alex Doe");
    await expect(details.getByLabel("Email")).toHaveValue(email);
    await details.getByLabel("Phone").fill("416 555 0199");
    await details.getByRole("button", { name: "Confirm booking" }).click();
    const again = await panel.getByText(/^HW-[2-9A-HJ-NP-Z]{6}$/).innerText();

    // One upcoming and one cancelled: the new booking is next, and the tabs
    // are worked from the keyboard.
    await page.goto("/account");
    await expect(next).toContainText(again);
    await expect(tabs.getByRole("tab")).toHaveText([
      "Upcoming 1",
      "Past 0",
      "Cancelled 1",
    ]);
    await expect(
      main.getByRole("tabpanel").getByText(again, { exact: true }),
    ).toBeVisible();
    await tabs.getByRole("tab", { name: "Upcoming 1" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.getByRole("tab", { name: "Past 0" })).toBeFocused();
    await expect(
      main.getByRole("tabpanel").getByText("No past bookings yet."),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.getByRole("tab", { selected: true })).toHaveText(
      "Cancelled 1",
    );
    await expect(page).toHaveURL(/\/account\?tab=cancelled$/);
    await expect(
      main.getByRole("tabpanel").getByText(reference, { exact: true }),
    ).toBeVisible();
  });
});

test.describe("forgotten passwords", () => {
  test("a guest resets their password from the emailed link, ending their other sessions", async ({
    page,
    browser,
  }, testInfo) => {
    needsDatabase();
    const email = uniqueEmail(testInfo, "reset");
    const main = page.getByRole("main");
    const newPassword = "a brand new password";
    await signUpAndConfirm(page, email);

    // Signed in on another device too.
    const elsewhere = await browser.newContext();
    const other = await elsewhere.newPage();
    await signIn(other, email, password);
    await expect(other).toHaveURL(/\/account$/);

    await main.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/sign-in");
    await main.getByRole("link", { name: "Forgot your password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await main.getByLabel("Email").fill(email);
    await main.getByRole("button", { name: "Email me a link" }).click();
    await expect(main.getByRole("status")).toHaveText(RESET_LINK_SENT_MESSAGE);

    const link = await linkInEmail("password_reset", email);
    expect(link.pathname).toBe("/reset-password");
    await page.goto(`/reset-password${link.search}`);
    await main.getByLabel("New password", { exact: true }).fill(newPassword);
    await main.getByLabel("Confirm new password").fill(newPassword);
    await main.getByRole("button", { name: "Set new password" }).click();

    // Signed straight in.
    await expect(page).toHaveURL(/\/account$/);
    await expect(main.getByText("Signed in as Alex Doe")).toBeVisible();

    // The other device was signed out.
    await other.goto("/account");
    await expect(other).toHaveURL(/\/sign-in$/);
    await elsewhere.close();

    // The link works once.
    await page.goto(`/reset-password${link.search}`);
    await main.getByLabel("New password", { exact: true }).fill(newPassword);
    await main.getByLabel("Confirm new password").fill(newPassword);
    await main.getByRole("button", { name: "Set new password" }).click();
    await expect(main.getByRole("alert")).toHaveText(
      INVALID_RESET_LINK_MESSAGE,
    );

    // The old password no longer works; the new one does.
    await expect(
      main.getByRole("link", { name: "Ask for a new link" }),
    ).toBeVisible();
    await page.context().clearCookies();
    await signIn(page, email, password);
    await expect(main.getByRole("alert")).toHaveText(
      GUEST_INVALID_CREDENTIALS_MESSAGE,
    );
    await signIn(page, email, newPassword);
    await expect(page).toHaveURL(/\/account$/);
  });
});

test.describe("account settings", () => {
  test("a guest edits their details, then deletes their account", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = uniqueEmail(testInfo, "settings");
    const main = page.getByRole("main");
    await signUpAndConfirm(page, email);

    await main.getByRole("link", { name: "Account settings" }).click();
    await expect(page).toHaveURL(/\/account\/settings$/);
    const details = main.getByRole("region", { name: "Your details" });
    await details.getByLabel("Name").fill("Alex Dee");
    await details.getByLabel("Phone").fill("416 555 0199");
    await details.getByRole("button", { name: "Save details" }).click();
    await expect(details.getByRole("status")).toHaveText(PROFILE_SAVED_MESSAGE);
    await page.reload();
    await expect(details.getByLabel("Name")).toHaveValue("Alex Dee");
    await expect(details.getByLabel("Phone")).toHaveValue("416 555 0199");

    const deletion = main.getByRole("region", { name: "Delete your account" });
    await deletion.getByLabel("Password").fill("not the password");
    await deletion.getByRole("button", { name: "Delete my account" }).click();
    await expect(deletion.getByRole("alert")).toHaveText(
      WRONG_PASSWORD_MESSAGE,
    );
    await deletion.getByLabel("Password").fill(password);
    await deletion.getByRole("button", { name: "Delete my account" }).click();
    await expect(page).toHaveURL(/\/$/);

    await signIn(page, email, password);
    await expect(main.getByRole("alert")).toHaveText(
      GUEST_INVALID_CREDENTIALS_MESSAGE,
    );
  });

  test("a guest's preferences set where the booking form starts", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = uniqueEmail(testInfo, "preferences");
    const main = page.getByRole("main");
    await signUpAndConfirm(page, email);

    await page.goto("/account/settings");
    const preferences = main.getByRole("region", { name: "Preferences" });
    const reminders = preferences.getByRole("checkbox", {
      name: "Email me a reminder the day before a booking",
    });
    await expect(reminders).toBeChecked();
    await reminders.uncheck();
    await preferences.getByLabel("Usual party size").selectOption("4");
    await preferences
      .getByLabel("Favourite location")
      .selectOption({ label: "Old Town" });
    await preferences.getByRole("button", { name: "Save preferences" }).click();
    await expect(preferences.getByRole("status")).toHaveText(
      PREFERENCES_SAVED_MESSAGE,
    );
    await page.reload();
    await expect(reminders).not.toBeChecked();
    await expect(preferences.getByLabel("Usual party size")).toHaveValue("4");
    await expect(preferences.getByLabel("Favourite location")).toHaveValue(
      "old-town",
    );

    await page.goto("/#book");
    const panel = page.locator("#book");
    await expect(panel.getByRole("combobox", { name: "Location" })).toHaveText(
      "Old Town",
    );
    await expect(panel.getByText("4 guests", { exact: true })).toBeVisible();

    // A link still wins over them.
    await page.goto("/?location=riverside&party=2#book");
    await expect(panel.getByRole("combobox", { name: "Location" })).toHaveText(
      "Riverside",
    );
    await expect(panel.getByText("2 guests", { exact: true })).toBeVisible();
  });
});
