import { expect, test } from "@playwright/test";

import { asOwnClient, bookingDay, chooseDate } from "./helpers";

test.beforeEach(asOwnClient);

// Queries on the manage page stay inside <main>: Next.js adds a hidden
// route announcer with role="alert" to every page.
test.describe("managing a booking", () => {
  test("a guest books, then changes the time and cancels", async ({ page }) => {
    // Riverside on its own day, so no other test needs these slots.
    await page.goto("/?location=riverside#book");
    const panel = page.locator("#book");
    await chooseDate(page, bookingDay(1));
    await panel.getByRole("button", { name: "Find a table" }).click();
    await panel.getByRole("radio").first().click();
    const details = panel.getByRole("form", { name: "Your details" });
    await details.getByLabel("Name").fill("Alex Doe");
    await details.getByLabel("Email").fill("alex@example.com");
    await details.getByLabel("Phone").fill("416 555 0199");
    await details.getByRole("button", { name: "Confirm booking" }).click();
    const reference = await panel
      .getByText(/^HW-[2-9A-HJ-NP-Z]{6}$/)
      .innerText();

    // The confirmation links to the manage page with the reference filled in.
    await panel.getByRole("link", { name: "Manage this booking" }).click();
    await expect(page).toHaveURL(/\/manage-booking\?reference=/);
    const main = page.getByRole("main");
    await expect(main.getByLabel("Booking reference")).toHaveValue(
      reference.slice(3),
    );
    await main.getByLabel("Email").fill("ALEX@example.com");
    await main.getByRole("button", { name: "Find booking" }).click();
    await expect(
      main.getByRole("heading", { name: `Booking ${reference}` }),
    ).toBeFocused();

    await main.getByRole("button", { name: "Change booking" }).click();
    await main.getByRole("button", { name: "Find times" }).click();
    // The first time is the booking's own; pick the next one.
    const newTime = main.getByRole("radio").nth(1);
    const label = await newTime.innerText();
    await newTime.click();
    await main.getByRole("button", { name: "Save changes" }).click();
    await expect(
      main.getByText("Your booking has been changed."),
    ).toBeVisible();
    await expect(main.getByText(label, { exact: true })).toBeVisible();

    await main.getByRole("button", { name: "Cancel booking" }).click();
    await main.getByRole("button", { name: "Yes, cancel booking" }).click();
    await expect(
      main.getByText("Your booking has been cancelled and the table released."),
    ).toBeVisible();
    await expect(main.getByText("Cancelled", { exact: true })).toBeVisible();
  });

  test("an unknown booking gets one message, whichever part is wrong", async ({
    page,
  }) => {
    await page.goto("/manage-booking");
    const main = page.getByRole("main");

    // The prerendered form is replaced when the page hydrates, taking
    // anything typed before then with it; retry until the live form has it.
    await expect(async () => {
      await main.getByLabel("Booking reference").fill("HW-7K3Q9P");
      await main.getByLabel("Email").fill("nobody@example.com");
      await main.getByRole("button", { name: "Find booking" }).click();

      await expect(main.getByRole("alert")).toHaveText(
        "We couldn't find a booking with that reference and email. Check both and try again.",
        { timeout: 2000 },
      );
    }).toPass();
  });

  test("the footer links to the manage page", async ({ page }) => {
    await page.goto("/");

    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Manage a booking" })
      .click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Manage your booking" }),
    ).toBeVisible();
  });
});
