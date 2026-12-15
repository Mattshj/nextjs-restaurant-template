"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { parseLocationId } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import { menu, type MenuSection } from "@/lib/data/menu";
import { countDishes, findPickupItem, formatDishCount } from "@/lib/orders";
import type { PlacedOrder, SavedGuestDetails } from "@/lib/types";

import type { OrderResult } from "./action-result";
import { getPickupOptionsAction, placeOrderAction } from "./actions";
import { addDish, canAdd, emptyBasket, quantityOf, removeDish } from "./basket";
import { BASKET_ID, BasketPanel } from "./basket-panel";
import { CheckoutForm, type CheckoutDetails } from "./checkout-form";
import { DishCard } from "./dish-card";
import { OrderConfirmation } from "./order-confirmation";
import { useBasket } from "./use-basket";
import type { LoadPickupOptions } from "./use-pickup-options";

type OrderFlowProps = {
  /** Server Actions by default; tests inject their own. */
  loadPickupOptions?: LoadPickupOptions;
  placeOrder?: (order: unknown) => Promise<OrderResult<PlacedOrder>>;
  loadSavedDetails?: () => Promise<SavedGuestDetails | null>;
};

/** The menu without the dishes that can't be ordered. */
const sections = menu.map((section: MenuSection) => ({
  ...section,
  items: section.items.filter((item) => findPickupItem(item.id)),
}));

/**
 * Ordering for pickup, on one page: the location, the menu with the basket
 * beside it, then when to collect and who for. Below `lg` the basket
 * follows the menu, and a bar that stays at the bottom of the screen leads
 * to it. Placing the order replaces the page with its confirmation.
 */
export function OrderFlow({
  loadPickupOptions = getPickupOptionsAction,
  placeOrder = placeOrderAction,
  loadSavedDetails,
}: OrderFlowProps) {
  const [basket, updateBasket] = useBasket();
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  // What the last change did, for screen readers.
  const [announcement, setAnnouncement] = useState("");
  const count = countDishes(basket.items);

  function change(id: string, apply: typeof addDish) {
    updateBasket((current) => apply(current, id));
    const quantity = quantityOf(apply(basket, id), id);
    const name = findPickupItem(id)?.name;
    setAnnouncement(
      quantity > 0
        ? `${name}: ${quantity} in your basket.`
        : `${name} removed from your basket.`,
    );
  }

  async function submit({ date, time, guest }: CheckoutDetails) {
    const result = await placeOrder({ ...basket, date, time, guest });
    if (result.ok) {
      setPlaced(result.value);
      setAnnouncement("");
      updateBasket(({ locationId }) => ({ ...emptyBasket, locationId }));
    }
    return result;
  }

  if (placed) {
    return (
      <OrderConfirmation
        order={placed}
        locationName={nameOf(placed.locationId)}
        onOrderAgain={() => setPlaced(null)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-10 md:gap-14">
      <header className="flex flex-col gap-8">
        <div className="flex flex-col gap-5">
          <h1 className="font-heading text-display font-extrabold tracking-display">
            Order pickup
          </h1>
          <p className="max-w-124 text-lg leading-relaxed text-muted-foreground">
            Choose your dishes, pick a time and collect them from the
            restaurant. You pay when you collect.
          </p>
        </div>
        <div id="order-location" className="flex scroll-mt-6 flex-col gap-3">
          <h2 id="order-location-label" className="text-sm font-semibold">
            Collect from
          </h2>
          <ToggleGroup
            type="single"
            aria-labelledby="order-location-label"
            value={basket.locationId}
            onValueChange={(value) => {
              // Pressing the chosen one again reports "": keep the choice.
              const locationId = parseLocationId(value);
              if (!locationId) return;
              updateBasket((current) => ({ ...current, locationId }));
            }}
          >
            {locations.map((location) => (
              <ToggleGroupItem
                key={location.id}
                value={location.id}
                className="border-current"
              >
                {location.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </header>

      <p role="status" className="sr-only">
        {announcement}
      </p>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-8 xl:gap-12">
        <div className="flex flex-col gap-12">
          {sections.map((section) => (
            <section
              key={section.id}
              aria-labelledby={`${section.id}-title`}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1">
                <h2
                  id={`${section.id}-title`}
                  className="font-heading text-4xl font-extrabold tracking-heading"
                >
                  {section.name}
                </h2>
                <p className="text-muted-foreground">{section.summary}</p>
              </div>
              <ul className="grid gap-4 md:grid-cols-2">
                {section.items.map((item) => (
                  <li key={item.id}>
                    <DishCard
                      item={item}
                      quantity={quantityOf(basket, item.id)}
                      canAdd={canAdd(basket, item.id)}
                      onAdd={() => change(item.id, addDish)}
                      onRemove={() => change(item.id, removeDish)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {count > 0 && (
            <div className="sticky bottom-4 z-10 lg:hidden">
              <Button
                asChild
                size="lg"
                className="w-full justify-between font-bold shadow-lg"
              >
                <a href={`#${BASKET_ID}`}>
                  <span>View basket</span>
                  <span>{formatDishCount(count)}</span>
                </a>
              </Button>
            </div>
          )}
        </div>

        <BasketPanel
          basket={basket}
          onAdd={(id) => change(id, addDish)}
          onRemove={(id) => change(id, removeDish)}
        />
      </div>

      <CheckoutForm
        locationId={basket.locationId}
        locationName={nameOf(basket.locationId)}
        basketEmpty={count === 0}
        onSubmit={submit}
        loadPickupOptions={loadPickupOptions}
        loadSavedDetails={loadSavedDetails}
      />
    </div>
  );
}

function nameOf(id: string) {
  return locations.find((location) => location.id === id)?.name ?? id;
}
