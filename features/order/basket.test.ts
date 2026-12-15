import { describe, expect, it } from "vitest";

import { DISH_QUANTITY_MAX, ORDER_DISHES_MAX } from "@/lib/orders";

import {
  addDish,
  canAdd,
  emptyBasket,
  parseBasket,
  quantityOf,
  removeDish,
  type Basket,
} from "./basket";

const basketOf = (items: Basket["items"]): Basket => ({
  locationId: "riverside",
  items,
});

describe("changing a basket", () => {
  it("adds dishes in menu order, whatever order they're chosen in", () => {
    const basket = ["honey-tart", "hearth-bread", "honey-tart"].reduce(
      addDish,
      emptyBasket,
    );

    expect(basket.items).toEqual([
      { id: "hearth-bread", quantity: 1 },
      { id: "honey-tart", quantity: 2 },
    ]);
  });

  it("takes a dish out with its last portion", () => {
    const basket = basketOf([{ id: "honey-tart", quantity: 2 }]);

    const one = removeDish(basket, "honey-tart");
    expect(quantityOf(one, "honey-tart")).toBe(1);
    expect(removeDish(one, "honey-tart").items).toEqual([]);
  });

  it("stops at the most of one dish", () => {
    const basket = basketOf([
      { id: "honey-tart", quantity: DISH_QUANTITY_MAX },
    ]);

    expect(canAdd(basket, "honey-tart")).toBe(false);
    expect(addDish(basket, "honey-tart")).toBe(basket);
    expect(canAdd(basket, "baked-apple")).toBe(true);
  });

  it("stops at the most dishes in an order", () => {
    const basket = basketOf([
      { id: "hearth-bread", quantity: 10 },
      { id: "half-chicken", quantity: 10 },
      { id: "honey-tart", quantity: ORDER_DISHES_MAX - 20 },
    ]);

    expect(canAdd(basket, "baked-apple")).toBe(false);
    expect(addDish(basket, "baked-apple")).toBe(basket);
  });
});

describe("parseBasket", () => {
  it("reads back a saved basket", () => {
    const basket = basketOf([{ id: "half-chicken", quantity: 2 }]);

    expect(parseBasket(JSON.stringify(basket))).toEqual(basket);
  });

  it.each([
    ["nothing saved", null],
    ["broken JSON", "{"],
    ["something else", '"basket"'],
    ["null", "null"],
    ["items that aren't a list", '{"items":{"id":"honey-tart"}}'],
  ])("starts empty with %s", (_, saved) => {
    expect(parseBasket(saved)).toEqual(emptyBasket);
  });

  it("leaves out what can't be ordered and keeps the rest", () => {
    const saved = JSON.stringify({
      locationId: "nowhere",
      items: [
        { id: "honey-tart", quantity: 1 },
        { id: "honey-tart", quantity: 4 },
        { id: "taken-off-the-menu", quantity: 1 },
        // Only served in the restaurant.
        { id: "grilled-prawns", quantity: 1 },
        { id: "baked-apple", quantity: 0 },
        { id: "half-chicken", quantity: 1.5 },
        { id: "hanger-steak", quantity: DISH_QUANTITY_MAX + 1 },
        { id: "hearth-bread", quantity: 2 },
        null,
      ],
    });

    expect(parseBasket(saved)).toEqual({
      locationId: emptyBasket.locationId,
      items: [
        { id: "hearth-bread", quantity: 2 },
        { id: "honey-tart", quantity: 1 },
      ],
    });
  });

  it("keeps no more dishes than an order can have", () => {
    const saved = JSON.stringify({
      locationId: "old-town",
      items: ["hearth-bread", "half-chicken", "honey-tart", "baked-apple"].map(
        (id) => ({ id, quantity: 10 }),
      ),
    });

    expect(parseBasket(saved).items).toHaveLength(ORDER_DISHES_MAX / 10);
  });
});
