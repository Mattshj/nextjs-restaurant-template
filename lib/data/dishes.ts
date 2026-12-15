import { menuItems, type MenuItem, type MenuItemId } from "./menu";

/** Dishes featured in the homepage's "From the hearth" section, in order. */
export const featuredDishIds = [
  "ember-carrots",
  "half-chicken",
  "hanger-steak",
] as const satisfies readonly MenuItemId[];

export type FeaturedDishId = (typeof featuredDishIds)[number];

export const featuredDishes: readonly (MenuItem & { id: FeaturedDishId })[] =
  menuItems.filter((item): item is MenuItem & { id: FeaturedDishId } =>
    (featuredDishIds as readonly string[]).includes(item.id),
  );
