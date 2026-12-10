import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { addDays, format, isSameMonth, startOfToday } from "date-fns";

/**
 * A date `offset` days ahead, distinct per browser project. Availability
 * is checked on the server against the real date, so dates are relative to
 * today rather than fixed. The server runs the in-memory mock (see
 * playwright.config.ts), where each time has one table: projects run in
 * parallel, so they book different days to never take each other's slot.
 */
export function bookingDay(offset: number) {
  const projects = ["desktop", "tablet", "mobile"];
  const project = Math.max(0, projects.indexOf(test.info().project.name));
  return addDays(startOfToday(), 2 + project * 2 + offset);
}

/**
 * Chooses `day` in the booking panel's calendar. The prerendered booking
 * form is replaced once the page hydrates (by the form that reads
 * `?location=`), which closes a calendar opened just before, so this tries
 * again until the date is set.
 */
export async function chooseDate(page: Page, day: Date) {
  const trigger = page.locator("#book").getByRole("button", { name: /^Date/ });
  // Day buttons are named like "Friday, December 4th, 2026".
  const dayButton = page.getByRole("button", { name: format(day, "PPPP") });
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") {
      await trigger.click({ timeout: 1000 });
    }
    if (!isSameMonth(day, startOfToday()) && !(await dayButton.isVisible())) {
      await page
        .getByRole("button", { name: "Go to the Next Month" })
        .click({ timeout: 1000 });
    }
    await dayButton.click({ timeout: 1000 });
    await expect(trigger).toContainText(format(day, "EEE d MMM"), {
      timeout: 1000,
    });
  }).toPass();
}

/**
 * Each test, and each retry, is its own guest. Every browser reaches the
 * server from localhost, so without this they would all share one client's
 * hold limits (lib/client-key.ts) and later tests would hit the cap on live
 * holds. `next start` trusts X-Forwarded-For when the client sends it; each
 * test gets a different IPv6 /64 from the documentation range.
 */
export async function asOwnClient(
  { page }: { page: Page },
  testInfo: TestInfo,
) {
  let hash = 0;
  for (const char of testInfo.testId) {
    hash = (hash * 31 + char.charCodeAt(0)) & 0xffff;
  }
  const network = `2001:db8:${testInfo.retry.toString(16)}:${hash.toString(16)}`;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `${network}::1` });
}
