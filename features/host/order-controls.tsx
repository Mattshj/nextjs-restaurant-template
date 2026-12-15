"use client";

import { useActionState, useRef, useState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { ORDER_MOVES, formatOrderReference } from "@/lib/orders";
import type { DayOrder } from "@/lib/types";

import { moveOrderAction, type OrderMoveState } from "./order-actions";

type OrderControlsProps = {
  order: Pick<DayOrder, "id" | "reference" | "status">;
  /** Whether its pickup day has come, so it can be ready or collected. */
  due: boolean;
  /** Handles the click: the Server Action by default; tests inject one. */
  action?: (
    previous: OrderMoveState,
    formData: FormData,
  ) => Promise<OrderMoveState>;
};

const initialState: OrderMoveState = { message: null };

const moveLabels = { ready: "Mark ready", collected: "Mark collected" };

/**
 * Buttons that move an order on: "Mark ready", then "Mark collected", and
 * "Cancel" until it's collected. Cancelling can't be undone and emails the
 * guest, so it asks first. Each button names the order for screen readers,
 * since every order has the same ones.
 */
export function OrderControls({
  order,
  due,
  action = moveOrderAction,
}: OrderControlsProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  // The status it was asked at, so an order that moves on stops asking.
  const [askedAt, setAskedAt] = useState<DayOrder["status"] | null>(null);
  const confirming = askedAt === order.status;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const reference = formatOrderReference(order.reference);
  const moves = ORDER_MOVES[order.status];
  const next = moves.find((move) => move !== "cancelled");

  return (
    <form action={formAction} className="flex flex-col gap-2 empty:hidden">
      {moves.length > 0 && (
        <>
          <input type="hidden" name="orderId" value={order.id} />
          <input type="hidden" name="from" value={order.status} />
          {confirming ? (
            <div
              role="group"
              aria-label={`Cancel ${reference}?`}
              className="flex flex-col gap-3"
            >
              <p className="text-sm">
                Cancel this order? The guest is told by email, and it
                can&rsquo;t be undone.
              </p>
              <div className="flex flex-wrap gap-2">
                <SubmitButton
                  name="to"
                  value="cancelled"
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  autoFocus
                >
                  Cancel order
                </SubmitButton>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setAskedAt(null);
                    // The cancel button is back once this has rendered.
                    requestAnimationFrame(() => cancelRef.current?.focus());
                  }}
                >
                  Keep it
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {next && due && (
                <SubmitButton
                  name="to"
                  value={next}
                  size="sm"
                  disabled={pending}
                  aria-label={`${moveLabels[next]} ${reference}`}
                >
                  {moveLabels[next]}
                </SubmitButton>
              )}
              <Button
                ref={cancelRef}
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                aria-label={`Cancel ${reference}`}
                onClick={() => setAskedAt(order.status)}
              >
                Cancel
              </Button>
            </div>
          )}
        </>
      )}
      <p aria-live="polite" className="text-sm font-semibold empty:hidden">
        {state.message}
      </p>
    </form>
  );
}
