import { expect, test } from "@playwright/test";

const footerPages = [
  { link: "Gift cards", path: "/gift-cards", title: "Give them dinner" },
  { link: "Careers", path: "/careers", title: "Work by the fire" },
  { link: "Accessibility", path: "/accessibility", title: "Room for everyone" },
];

test.describe("information pages", () => {
  for (const { link, path, title } of footerPages) {
    test(`the footer leads to ${path}`, async ({ page }) => {
      await page.goto("/");
      await page
        .getByRole("navigation", { name: "Footer" })
        .getByRole("link", { name: link })
        .click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBe(0);
    });
  }

  test("an unknown address gets a 404 with a way back", async ({ page }) => {
    const response = await page.goto("/no-such-page");

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "That’s not on the menu",
    );
    await page.getByRole("link", { name: "Go to the homepage" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
