import { describe, expect, it } from "vitest";

import { menu } from "@/lib/data/menu";

import {
  filterMenu,
  menuHref,
  noFilter,
  parseMenuFilter,
  type MenuFilter,
} from "./menu-filter";

const parse = (search: string) => parseMenuFilter(new URLSearchParams(search));
const dishes = (filter: MenuFilter) =>
  filterMenu(menu, filter).flatMap((section) => section.items);

describe("parseMenuFilter", () => {
  it("reads the diet and the allergens, in display order", () => {
    expect(parse("diet=vegan&without=sesame,milk")).toEqual({
      diet: "vegan",
      without: ["milk", "sesame"],
    });
  });

  it("ignores values it doesn't know", () => {
    expect(parse("diet=carnivore&without=gold,,milk,milk")).toEqual({
      diet: null,
      without: ["milk"],
    });
    expect(parse("")).toEqual(noFilter);
  });
});

describe("menuHref", () => {
  it("gives a link that reads back as the same filter", () => {
    const filter: MenuFilter = {
      diet: "vegetarian",
      without: ["gluten", "tree-nuts"],
    };
    const href = menuHref(filter);

    expect(href).toBe("/menu?diet=vegetarian&without=gluten,tree-nuts");
    expect(parse(href.split("?")[1])).toEqual(filter);
  });

  it("is the plain page when nothing is filtered", () => {
    expect(menuHref(noFilter)).toBe("/menu");
  });
});

describe("filterMenu", () => {
  it("keeps vegan dishes when showing vegetarian ones", () => {
    const diets = dishes({ diet: "vegetarian", without: [] }).map(
      (item) => item.diet,
    );
    expect(new Set(diets)).toEqual(new Set(["vegetarian", "vegan"]));
  });

  it("leaves out every dish with a chosen allergen", () => {
    const shown = dishes({ diet: null, without: ["milk", "gluten"] });

    expect(shown).not.toHaveLength(0);
    for (const { name, allergens } of shown) {
      expect(allergens, name).not.toContain("milk");
      expect(allergens, name).not.toContain("gluten");
    }
  });

  it("drops a section with nothing left in it", () => {
    const section = { ...menu[0], items: [menu[0].items[0]] };
    expect(filterMenu([section], { diet: "vegan", without: [] })).toEqual([]);
  });
});
