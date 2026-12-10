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
 * Chooses `day` in the booking panel's calendar, in one pass: the form
 * keeps its state as the page hydrates (#53), so a calendar opened early
 * stays open.
 */
export async function chooseDate(page: Page, day: Date) {
  const trigger = page.locator("#book").getByRole("button", { name: /^Date/ });
  await trigger.click();
  if (!isSameMonth(day, startOfToday())) {
    await page.getByRole("button", { name: "Go to the Next Month" }).click();
  }
  // Day buttons are named like "Friday, December 4th, 2026".
  await page.getByRole("button", { name: format(day, "PPPP") }).click();
  await expect(trigger).toContainText(format(day, "EEE d MMM"));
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
