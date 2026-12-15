import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { addDays, format } from "date-fns";
import postgres from "postgres";

import { toIsoDate } from "@/lib/booking";
import { EVENT_DATE_PAST_MESSAGE } from "@/lib/enquiries/rules";

import { asOwnClient } from "./helpers";

test.beforeEach(asOwnClient);

/*
 * Enquiries are kept in PostgreSQL whatever BOOKING_SERVICE says, so the
 * journey from guest to staff needs the server's database and a staff
 * account. CI has both; without them it is skipped.
 */
const databaseUrl = process.env.DATABASE_URL;

const host = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
  name: process.env.E2E_STAFF_NAME ?? "",
};

const eventDay = addDays(new Date(), 45);

async function inDatabase<T>(run: (sql: postgres.Sql) => Promise<T>) {
  const sql = postgres(databaseUrl ?? "", { onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/**
 * An email for this browser project alone, with nothing sent from
 * it yet: the projects run at once against one database, and a retry
 * mustn't find an earlier attempt's enquiry.
 */
async function freshEmail(testInfo: TestInfo) {
  const email = `e2e-enquiry-${testInfo.project.name}@example.com`;
  await inDatabase(async (sql) => {
    await sql`delete from enquiries where guest_email = ${email}`;
    await sql`delete from email_outbox where recipient = ${email}`;
  });
  return email;
}

const enquiryForm = (page: Page) =>
  page.getByRole("form", { name: "Private dining enquiry" });

async function fillForm(page: Page, name: string, email: string) {
  const form = enquiryForm(page);
  await form.getByLabel("Date").fill(toIsoDate(eventDay));
  await form.getByLabel("Group size").fill("24");
  await form.getByLabel("Budget (optional)").fill("about 60 a head");
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Email").fill(email);
}

test.describe("private dining", () => {
  test("the homepage leads to the enquiry form", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: "Larger group? Plan an event" }),
    ).toHaveAttribute("href", "/private-dining");

    await page
      .getByRole("region", { name: "Private dining & events" })
      .getByRole("link", { name: "Start an enquiry" })
      .click();

    await expect(page).toHaveURL(/\/private-dining$/);
    await expect(page).toHaveTitle("Private dining & events · Hearthwick");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Private dining, by the fire.",
      }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Start an enquiry" }).click();
    await expect(
      page.getByRole("heading", { name: "Plan your event" }),
    ).toBeInViewport();
  });

  test("the page fits the viewport, also with every problem shown", async ({
    page,
  }) => {
    await page.goto("/private-dining");
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
    expect(await overflow()).toBe(0);

    const form = enquiryForm(page);
    await form.getByRole("button", { name: "Send enquiry" }).click();

    const date = form.getByLabel("Date");
    await expect(date).toHaveAttribute("aria-invalid", "true");
    await expect(date).toHaveAccessibleDescription(
      "Choose a date. A best guess is fine.",
    );
    expect(await overflow()).toBe(0);
  });

  test("a past date is refused, keeping what was typed", async ({ page }) => {
    await page.goto("/private-dining");
    await fillForm(page, "Alex Doe", "alex@example.com");
    const form = enquiryForm(page);
    await form.getByLabel("Date").fill("2020-01-01");

    await form.getByRole("button", { name: "Send enquiry" }).click();

    await expect(form.getByText(EVENT_DATE_PAST_MESSAGE)).toBeVisible();
    await expect(form.getByLabel("Name")).toHaveValue("Alex Doe");
  });

  test("the staff page needs a staff session", async ({ page }) => {
    await page.goto("/host/enquiries");

    await expect(page).toHaveURL(/\/staff\/sign-in/);
  });

  test("a guest sends an enquiry, and staff see it and move it on", async ({
    page,
  }, testInfo) => {
    test.skip(
      !databaseUrl || !host.email,
      "Needs a staff account in PostgreSQL (see CI).",
    );
    const email = await freshEmail(testInfo);
    const name = `Robin ${testInfo.project.name}`;

    await page.goto("/private-dining");
    await fillForm(page, name, email);
    await enquiryForm(page)
      .getByRole("button", { name: "Send enquiry" })
      .click();

    const sent = page.getByRole("heading", {
      name: `Thank you, ${name}. We have your enquiry.`,
    });
    await expect(sent).toBeFocused();
    await expect(
      page.getByText(format(eventDay, "EEEE d MMMM yyyy")),
    ).toBeVisible();
    // Its acknowledgement waits in the outbox for the worker.
    const emails = await inDatabase(
      (sql) =>
        sql`select kind, status from email_outbox where recipient = ${email}`,
    );
    expect([...emails]).toEqual([
      { kind: "enquiry_received", status: "pending" },
    ]);

    await page.goto("/staff/sign-in");
    const main = page.getByRole("main");
    await main.getByLabel("Email").fill(host.email);
    await main.getByLabel("Password").fill(host.password);
    await main.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/host$/);
    await main.getByRole("link", { name: "Enquiries", exact: true }).click();
    await expect(page).toHaveURL(/\/host\/enquiries$/);

    await main.getByRole("link", { name: /^New \(\d+\)$/ }).click();
    await expect(page).toHaveURL(/\?status=new$/);
    await expect(
      main.getByRole("heading", { name: "New enquiries" }),
    ).toBeVisible();
    const card = main.getByRole("article", { name });
    await expect(card.getByText("24 guests")).toBeVisible();
    await expect(card.getByText("about 60 a head")).toBeVisible();
    await expect(card.getByRole("link", { name: email })).toBeVisible();

    // It leaves the list of new ones, and is found among those contacted.
    await card.getByRole("button", { name: `Mark contacted: ${name}` }).click();
    await expect(page.getByText("Enquiry marked contacted")).toBeVisible();
    await expect(card).toHaveCount(0);
    await main.getByRole("link", { name: /^Contacted \(\d+\)$/ }).click();
    await expect(page).toHaveURL(/\?status=contacted$/);
    await expect(
      card.getByText(`Marked contacted by ${host.name},`),
    ).toBeVisible();
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("the form says what it needs instead of failing", async ({ page }) => {
      await page.goto("/private-dining");

      await expect(
        enquiryForm(page).getByRole("button", { name: "Send enquiry" }),
      ).toBeDisabled();
      // Playwright's text search skips <noscript>; the form's unit test
      // checks the words.
      await expect(enquiryForm(page).locator("noscript p")).toBeVisible();
    });
  });
});
