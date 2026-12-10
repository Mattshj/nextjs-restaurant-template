import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";
import { format } from "date-fns";

import { asOwnClient, bookingDay, chooseDate } from "./helpers";

test.beforeEach(asOwnClient);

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

    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Add to calendar" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      /^hearthwick-[2-9a-hj-np-z]{6}\.ics$/,
    );
    const calendar = readFileSync(await file.path(), "utf8");
    expect(calendar).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(calendar).toContain("SUMMARY:Table at Hearthwick Riverside");
  });

  test("a link can preset the location and party size", async ({ page }) => {
    await page.goto("/?location=old-town&party=6#book");
    const panel = page.locator("#book");

    await expect(panel.getByRole("combobox", { name: "Location" })).toHaveText(
      "Old Town",
    );
    await expect(panel.getByText("6 guests", { exact: true })).toBeVisible();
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
