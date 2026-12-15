"use server";

import { refresh } from "next/cache";

import { setOrderStatus } from "@/lib/host";
import { HostActionError } from "@/lib/host/rules";
import {
  ORDER_CHANGED_MESSAGE,
  parseOrderMove,
  parseOrderStatus,
} from "@/lib/orders";

/** What an order's buttons show after a click. */
export type OrderMoveState = {
  /** Why the last click failed; `null` if it worked or before any. */
  message: string | null;
};

/**
 * Moves a pickup order on, from the buttons on the orders page: `orderId`,
 * the status it had on the page (`from`), and the button clicked (`to`).
 * Refreshes the list either way, so the host sees the latest even when the
 * order had changed.
 */
export async function moveOrderAction(
  _previous: OrderMoveState,
  formData: FormData,
): Promise<OrderMoveState> {
  const orderId = formData.get("orderId");
  const from = parseOrderStatus(formData.get("from"));
  const to = parseOrderMove(formData.get("to"));

  let message: string | null = null;
  try {
    if (typeof orderId !== "string" || !from || !to) {
      throw new HostActionError(ORDER_CHANGED_MESSAGE);
    }
    await setOrderStatus({ orderId, from, to });
  } catch (error) {
    if (!(error instanceof HostActionError)) throw error;
    message = error.message;
  }
  refresh();
  return { message };
}
