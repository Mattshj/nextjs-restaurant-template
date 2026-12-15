import { expect, test } from "@playwright/test";

test.describe("menu", () => {
  test("the homepage leads to the whole menu", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /Full menu & allergens/ }).click();

    await expect(page).toHaveURL(/\/menu$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "The menu" }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("heading", { level: 3 }),
    ).toHaveCount(24);
  });

  test("a filtered menu survives a reload", async ({ page }) => {
    await page.goto("/menu");
    await page.getByRole("radio", { name: "Vegetarian" }).click();
    await page.getByRole("button", { name: "Tree nuts" }).click();

    await expect(page).toHaveURL(/\?diet=vegetarian&without=tree-nuts$/);
    const dishes = page.getByRole("main").getByRole("heading", { level: 3 });
    await expect(dishes.filter({ hasText: "Hanger steak" })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("radio", { name: "Vegetarian" })).toBeChecked();
    await expect(
      dishes.filter({ hasText: "Ember-roasted carrots" }),
    ).toHaveCount(0);
    await expect(dishes.filter({ hasText: "Hearth bread" })).toBeVisible();
  });

  test("fits the viewport without horizontal scrolling", async ({ page }) => {
    await page.goto("/menu");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBe(0);
  });
});
