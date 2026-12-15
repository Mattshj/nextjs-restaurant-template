import { MinusIcon, PlusIcon } from "lucide-react";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";

type QuantityControlProps = {
  /** The dish, for the buttons' names. */
  name: string;
  quantity: number;
  /** Whether one more is allowed. */
  canAdd: boolean;
  onAdd: () => void;
  onRemove: () => void;
  /** The add button, so focus can go there once the last one is removed. */
  addRef?: Ref<HTMLButtonElement>;
};

/**
 * "Add", or − n + once the dish is in the basket. The add button is the
 * same element throughout, so it keeps keyboard focus as it changes. At a
 * limit it is `aria-disabled` rather than `disabled`, for the same reason.
 */
export function QuantityControl({
  name,
  quantity,
  canAdd,
  onAdd,
  onRemove,
  addRef,
}: QuantityControlProps) {
  const inBasket = quantity > 0;
  return (
    <div
      role="group"
      aria-label={`Quantity of ${name}`}
      className="flex shrink-0 items-center gap-1"
    >
      {inBasket && (
        <>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={quantity === 1 ? `Remove ${name}` : `One fewer ${name}`}
            onClick={onRemove}
          >
            <MinusIcon aria-hidden="true" />
          </Button>
          <span className="min-w-8 text-center font-semibold tabular-nums">
            {quantity}
          </span>
        </>
      )}
      <Button
        ref={addRef}
        type="button"
        variant="secondary"
        size={inBasket ? "icon" : "default"}
        aria-label={inBasket ? `One more ${name}` : `Add ${name}`}
        aria-disabled={!canAdd}
        onClick={() => canAdd && onAdd()}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
      >
        <PlusIcon aria-hidden="true" />
        {!inBasket && "Add"}
      </Button>
    </div>
  );
}
