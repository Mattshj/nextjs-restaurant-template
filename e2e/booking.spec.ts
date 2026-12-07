import { expect, test, type Page } from "@playwright/test";
import { addDays, format, isSameMonth, startOfToday } from "date-fns";

/**
 * A date `offset` days ahead, distinct per browser project. Availability
 * is checked on the server against the real date, so dates are relative to
 * today rather than fixed. The server runs the in-memory mock (see
 * playwright.config.ts), where each time has one table: projects run in
 * parallel, so they book different days to never take each other's slot.
 */
function bookingDay(offset: number) {
  const projects = ["desktop", "tablet", "mobile"];
  const project = Math.max(0, projects.indexOf(test.info().project.name));
  return addDays(startOfToday(), 2 + project * 2 + offset);
}

async function chooseDate(page: Page, day: Date) {
  const panel = page.locator("#book");
  await panel.getByRole("button", { name: /^Date/ }).click();
  if (!isSameMonth(day, startOfToday())) {
    await page.getByRole("button", { name: "Go to the Next Month" }).click();
  }
  // Day buttons are named like "Friday, December 4th, 2026".
  await page.getByRole("button", { name: format(day, "PPPP") }).click();
}

/**
 * Each test, and each retry, is its own guest. Every browser reaches the
 * server from localhost, so without this they would all share one client's
 * hold limits (lib/client-key.ts) and later tests would hit the cap on live
 * holds. `next start` trusts X-Forwarded-For when the client sends it; each
 * test gets a different IPv6 /64 from the documentation range.
 */
test.beforeEach(async ({ page }, testInfo) => {
  let hash = 0;
  for (const char of testInfo.testId) {
    hash = (hash * 31 + char.charCodeAt(0)) & 0xffff;
  }
  const network = `2001:db8:${testInfo.retry.toString(16)}:${hash.toString(16)}`;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `${network}::1` });
});

test.describe("booking a table", () => {
  test("a guest finds open times and holds a table", async ({ page }) => {
    await page.goto("/#book");
    const panel = page.locator("#book");
    const day = bookingDay(0);

    await chooseDate(page, day);
    await panel.getByRole("button", { name: "More guests" }).click();
    await panel.getByRole("button", { name: "Find a table" }).click();

    const times = panel.getByRole("radiogroup", { name: /Open at Downtown/ });
    const slot = times.getByRole("radio").first();
    const label = await slot.innerText();
    await slot.click();

    await expect(slot).toBeChecked();
    await expect(page.getByText("Table held for 10 minutes")).toBeVisible();
    // Exact, because the details form repeats this line in a sentence.
    await expect(
      page.getByText(
        `Downtown · ${format(day, "EEE d MMM")} · ${label} · 3 guests`,
        { exact: true },
      ),
    ).toBeVisible();
  });

  test("a guest completes a booking and gets a reference", async ({ page }) => {
    // Riverside, so this never takes a Downtown slot another test uses.
    await page.goto("/?location=riverside#book");
    const panel = page.locator("#book");
    const day = bookingDay(0);

    await chooseDate(page, day);
    await panel.getByRole("button", { name: "Find a table" }).click();
    const slot = panel.getByRole("radio").first();
    const label = await slot.innerText();
    await slot.click();

    const details = panel.getByRole("form", { name: "Your details" });
    await details.getByLabel("Name").fill("Alex Doe");
    await details.getByLabel("Email").fill("alex@example.com");
    await details.getByLabel("Phone").fill("416 555 0199");
    await details
      .getByLabel("Special requests (optional)")
      .fill("A high chair");
    await details.getByRole("button", { name: "Confirm booking" }).click();

    const heading = panel.getByRole("heading", {
      name: "You’re booked, Alex Doe",
    });
    await expect(heading).toBeFocused();
    await expect(panel.getByText(/^HW-[2-9A-HJ-NP-Z]{6}$/)).toBeVisible();
    await expect(
      panel.getByText(format(day, "EEEE d MMMM yyyy")),
    ).toBeVisible();
    await expect(panel.getByText(label, { exact: true })).toBeVisible();
  });

  test("a location's Book link preselects it", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("link", { name: "Book Riverside" }).click();

    await expect(page).toHaveURL(/\?location=riverside#book$/);
    await expect(
      page.locator("#book").getByRole("combobox", { name: "Location" }),
    ).toHaveText("Riverside");
  });

  test("time slots can be chosen with the keyboard", async ({ page }) => {
    await page.goto("/#book");
    const panel = page.locator("#book");
    await chooseDate(page, bookingDay(1));
    await panel.getByRole("button", { name: "Find a table" }).click();
    const radios = panel.getByRole("radio");
    await expect(radios.first()).toBeVisible();

    await radios.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(radios.nth(1)).toBeFocused();
    await page.keyboard.press("Space");

    await expect(radios.nth(1)).toBeChecked();
    await expect(page.getByText("Table held for 10 minutes")).toBeVisible();
  });
});
