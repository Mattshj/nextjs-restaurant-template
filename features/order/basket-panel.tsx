import { useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  ORDER_DISHES_MAX,
  ORDER_TOO_LARGE_MESSAGE,
  countDishes,
  findPickupItem,
  formatDishCount,
} from "@/lib/orders";

import { canAdd, type Basket } from "./basket";
import { QuantityControl } from "./quantity-control";

/** Where links to the basket and the checkout go. */
export const BASKET_ID = "basket";
export const CHECKOUT_ID = "checkout";

type BasketPanelProps = {
  basket: Basket;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
};

/**
 * "Your basket": the dishes chosen so far. Beside the menu on wide screens,
 * where a long one scrolls inside the panel so the link to the checkout
 * stays in view; below the menu on narrow ones.
 */
export function BasketPanel({ basket, onAdd, onRemove }: BasketPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const count = countDishes(basket.items);

  function remove(id: string, quantity: number) {
    // The whole row goes with the last one, and focus with it.
    if (quantity === 1) headingRef.current?.focus();
    onRemove(id);
  }

  return (
    <section
      id={BASKET_ID}
      aria-labelledby="basket-title"
      className="flex scroll-mt-6 flex-col gap-5 rounded-banner bg-card p-6 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2
          id="basket-title"
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-2xl font-extrabold tracking-heading"
        >
          Your basket
        </h2>
        {count > 0 && (
          <p className="text-sm text-muted-foreground">
            {formatDishCount(count)}
          </p>
        )}
      </div>

      {count === 0 ? (
        <p className="text-muted-foreground">
          Nothing here yet. Add a dish from the menu to start your order.
        </p>
      ) : (
        <>
          <ul className="flex min-h-0 flex-col divide-y divide-border lg:-mx-2 lg:overflow-y-auto lg:px-2">
            {basket.items.map(({ id, quantity }) => {
              const name = findPickupItem(id)?.name ?? id;
              return (
                <li
                  key={id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <span className="font-semibold">{name}</span>
                  <QuantityControl
                    name={name}
                    quantity={quantity}
                    canAdd={canAdd(basket, id)}
                    onAdd={() => onAdd(id)}
                    onRemove={() => remove(id, quantity)}
                  />
                </li>
              );
            })}
          </ul>
          {count >= ORDER_DISHES_MAX && (
            <p className="text-sm">{ORDER_TOO_LARGE_MESSAGE}</p>
          )}
          <Button asChild size="lg" className="w-full font-bold">
            <a href={`#${CHECKOUT_ID}`}>Choose a pickup time</a>
          </Button>
        </>
      )}
    </section>
  );
}
