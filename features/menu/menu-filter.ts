import {
  allergenNames,
  type Allergen,
  type Diet,
  type MenuItem,
  type MenuSection,
} from "@/lib/data/menu";

/** What a guest has asked to see. Lives in the URL: `?diet=&without=`. */
export type MenuFilter = {
  diet: Diet | null;
  /** Allergens to leave out, in display order. */
  without: readonly Allergen[];
};

export const noFilter: MenuFilter = { diet: null, without: [] };

export const allergens = Object.keys(allergenNames) as Allergen[];

/** Reads a filter from the URL, ignoring anything it doesn't recognise. */
export function parseMenuFilter(params: URLSearchParams): MenuFilter {
  const diet = params.get("diet");
  const without = params.get("without")?.split(",") ?? [];
  return {
    diet: diet === "vegetarian" || diet === "vegan" ? diet : null,
    without: allergens.filter((allergen) => without.includes(allergen)),
  };
}

/** The URL for a filter: the plain path when nothing is filtered. */
export function menuHref({ diet, without }: MenuFilter): string {
  const params = [
    diet && `diet=${diet}`,
    without.length > 0 && `without=${without.join(",")}`,
  ].filter(Boolean);
  return params.length > 0 ? `/menu?${params.join("&")}` : "/menu";
}

function matches(item: MenuItem, { diet, without }: MenuFilter): boolean {
  // Vegan dishes suit vegetarians too.
  const suitsDiet =
    diet === null ||
    item.diet === "vegan" ||
    (diet === "vegetarian" && item.diet === "vegetarian");
  return (
    suitsDiet && !item.allergens.some((allergen) => without.includes(allergen))
  );
}

/** The menu with only matching dishes, without sections left empty. */
export function filterMenu(
  menu: readonly MenuSection[],
  filter: MenuFilter,
): MenuSection[] {
  return menu
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => matches(item, filter)),
    }))
    .filter((section) => section.items.length > 0);
}
