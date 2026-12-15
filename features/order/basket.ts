import { DEFAULT_LOCATION_ID, parseLocationId } from "@/lib/booking";
import {
  DISH_QUANTITY_MAX,
  ORDER_DISHES_MAX,
  countDishes,
  findPickupItem,
  inMenuOrder,
  isDishQuantity,
} from "@/lib/orders";
import type { LocationId } from "@/lib/types";

/** What a guest has chosen so far, before they place the order. */
export type Basket = {
  locationId: LocationId;
  /** In menu order, each dish once. */
  items: readonly { id: string; quantity: number }[];
};

export const emptyBasket: Basket = {
  locationId: DEFAULT_LOCATION_ID,
  items: [],
};

/** How many of a dish are in the basket. */
export function quantityOf(basket: Basket, id: string): number {
  return basket.items.find((item) => item.id === id)?.quantity ?? 0;
}

/** Whether one more of a dish fits: its own limit, and the order's. */
export function canAdd(basket: Basket, id: string): boolean {
  return (
    quantityOf(basket, id) < DISH_QUANTITY_MAX &&
    countDishes(basket.items) < ORDER_DISHES_MAX
  );
}

/** The basket with one more of a dish, or unchanged at a limit. */
export function addDish(basket: Basket, id: string): Basket {
  return canAdd(basket, id)
    ? withQuantity(basket, id, quantityOf(basket, id) + 1)
    : basket;
}

/** The basket with one fewer of a dish; the last one takes it out. */
export function removeDish(basket: Basket, id: string): Basket {
  return withQuantity(basket, id, quantityOf(basket, id) - 1);
}

function withQuantity(basket: Basket, id: string, quantity: number): Basket {
  const others = basket.items.filter((item) => item.id !== id);
  return {
    ...basket,
    items: quantity > 0 ? inMenuOrder([...others, { id, quantity }]) : others,
  };
}

/**
 * Reads a saved basket. It may be from before a menu change, or edited by
 * hand, so dishes that can't be ordered and impossible quantities are left
 * out rather than trusted.
 */
export function parseBasket(saved: string | null): Basket {
  let value: unknown;
  try {
    value = JSON.parse(saved ?? "null");
  } catch {
    return emptyBasket;
  }
  if (typeof value !== "object" || value === null) return emptyBasket;

  const { locationId, items } = value as Record<string, unknown>;
  const kept: { id: string; quantity: number }[] = [];
  for (const entry of Array.isArray(items) ? items : []) {
    const { id, quantity } = (entry ?? {}) as Record<string, unknown>;
    const dish = findPickupItem(id);
    if (
      dish &&
      isDishQuantity(quantity) &&
      !kept.some((item) => item.id === dish.id) &&
      countDishes(kept) + quantity <= ORDER_DISHES_MAX
    ) {
      kept.push({ id: dish.id, quantity });
    }
  }
  return {
    locationId: parseLocationId(locationId) ?? DEFAULT_LOCATION_ID,
    items: inMenuOrder(kept),
  };
}
