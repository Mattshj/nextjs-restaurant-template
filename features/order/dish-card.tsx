import { useRef } from "react";

import { Badge } from "@/components/ui/badge";
import { allergenNames, menuItemLabels, type MenuItem } from "@/lib/data/menu";
import { DISH_QUANTITY_MAX, DISH_QUANTITY_MESSAGE } from "@/lib/orders";

import { QuantityControl } from "./quantity-control";

type DishCardProps = {
  item: MenuItem;
  quantity: number;
  canAdd: boolean;
  onAdd: () => void;
  onRemove: () => void;
};

/** A dish that can be ordered: what it is, what's in it, and how many. */
export function DishCard({
  item,
  quantity,
  canAdd,
  onAdd,
  onRemove,
}: DishCardProps) {
  const addRef = useRef<HTMLButtonElement>(null);
  const contains = item.allergens.map((a) => allergenNames[a].toLowerCase());

  function remove() {
    // The button pressed goes with the last one.
    if (quantity === 1) addRef.current?.focus();
    onRemove();
  }

  return (
    <article className="flex h-full flex-col gap-4 rounded-card bg-card p-5 md:p-6">
      <div className="flex flex-col gap-1.5">
        <h3 className="text-lg font-semibold">{item.name}</h3>
        <p className="text-muted-foreground">{item.description}</p>
      </div>
      <div className="flex flex-col gap-3">
        <ul aria-label="Labels" className="flex flex-wrap gap-1.5 empty:hidden">
          {menuItemLabels(item).map((label) => (
            <li key={label}>
              <Badge variant="subtle" size="sm">
                {label}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {contains.length > 0
            ? `Contains ${contains.join(", ")}`
            : "None of the listed allergens"}
        </p>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
        <p className="font-semibold">{item.price}</p>
        <QuantityControl
          name={item.name}
          quantity={quantity}
          canAdd={canAdd}
          onAdd={onAdd}
          onRemove={remove}
          addRef={addRef}
        />
        {quantity === DISH_QUANTITY_MAX && (
          <p className="basis-full text-sm">{DISH_QUANTITY_MESSAGE}</p>
        )}
      </div>
    </article>
  );
}
