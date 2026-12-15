import { describe, expect, it } from "vitest";

import { findMenuItem, menu, menuItemLabels, menuItems } from "./menu";

describe("menu", () => {
  it("gives every section and dish its own id", () => {
    const ids = [...menu, ...menuItems].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("never calls a dish vegan when it contains an animal allergen", () => {
    const vegan = menuItems.filter((item) => item.diet === "vegan");
    const animal = ["milk", "egg", "fish", "shellfish"];

    expect(vegan).not.toHaveLength(0);
    for (const { name, allergens } of vegan) {
      expect(
        allergens.filter((a) => animal.includes(a)),
        name,
      ).toEqual([]);
    }
  });

  it("never calls a dish vegetarian when it contains fish or shellfish", () => {
    const vegetarian = menuItems.filter((item) => item.diet);
    for (const { name, allergens } of vegetarian) {
      expect(allergens, name).not.toContain("fish");
      expect(allergens, name).not.toContain("shellfish");
    }
  });

  it("keeps prices as placeholders until real content is provided", () => {
    expect(new Set(menuItems.map((item) => item.price))).toEqual(
      new Set(["[PRICE]"]),
    );
  });
});

describe("findMenuItem", () => {
  it("finds a dish by id, and nothing for an unknown one", () => {
    expect(findMenuItem("hanger-steak")?.name).toBe("Hanger steak");
    expect(findMenuItem("constructor")).toBeUndefined();
  });
});

describe("menuItemLabels", () => {
  const dish = {
    id: "dish",
    name: "Dish",
    price: "[PRICE]",
    description: "",
  };

  it("says gluten-free only when there's no gluten", () => {
    expect(menuItemLabels({ ...dish, allergens: ["milk"] })).toEqual([
      "Gluten-free",
    ]);
    expect(menuItemLabels({ ...dish, allergens: ["gluten"] })).toEqual([]);
  });

  it("puts the chef's pick first, then the diet", () => {
    expect(
      menuItemLabels({
        ...dish,
        allergens: [],
        diet: "vegan",
        chefsPick: true,
      }),
    ).toEqual(["Chef’s pick", "Vegan", "Gluten-free"]);
  });
});
