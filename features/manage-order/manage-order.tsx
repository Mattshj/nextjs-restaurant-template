"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { LookupForm } from "@/components/lookup-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ORDER_REQUEST_FAILED_MESSAGE,
  type OrderResult,
} from "@/features/order/action-result";
import { formatTime, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import { ORDER_CLOSED_MESSAGES, formatOrderReference } from "@/lib/orders";
import type { ManagedOrder, OrderLookup, OrderStatus } from "@/lib/types";

import { cancelOrderAction, findOrderAction } from "./actions";

type OrderRequestAction = (
  lookup: OrderLookup,
) => Promise<OrderResult<ManagedOrder>>;

type ManageOrderProps = {
  /** Prefills the lookup form's reference, e.g. from `?reference=`. */
  initialReference?: string;
  /** Server Actions by default; tests inject their own. */
  findOrder?: OrderRequestAction;
  cancelOrder?: OrderRequestAction;
};

const labelClass = "text-sm font-semibold text-muted-on-graphite";

export const ORDER_CANCELLED_NOTICE =
  "Your order has been cancelled. There is nothing to collect or pay.";

/**
 * Finds a pickup order by reference and email, shows where it is, and lets
 * the guest cancel it while the kitchen has enough notice. Each step
 * replaces the last, so focus moves to the order's heading whenever it's
 * shown again.
 */
export function ManageOrder({
  initialReference,
  findOrder = findOrderAction,
  cancelOrder = cancelOrderAction,
}: ManageOrderProps) {
  const [found, setFound] = useState<{
    lookup: OrderLookup;
    order: ManagedOrder;
  } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped to move focus to the order's heading once it has rendered.
  const [focusRequest, setFocusRequest] = useState(0);

  function show(
    lookup: OrderLookup,
    order: ManagedOrder,
    message: string | null = null,
  ) {
    setFound({ lookup, order });
    setCancelling(false);
    setNotice(message);
    setFocusRequest((count) => count + 1);
  }

  /** Runs a request. @returns why it failed, for the guest, or `null`. */
  async function request(
    run: OrderRequestAction,
    lookup: OrderLookup,
    message?: string,
  ) {
    try {
      const result = await run(lookup);
      if (!result.ok) return result.message;
      show(lookup, result.value, message);
      return null;
    } catch {
      return ORDER_REQUEST_FAILED_MESSAGE;
    }
  }

  if (!found) {
    return (
      <LookupForm
        noun="order"
        prefix="PU"
        initialReference={initialReference}
        onFind={(lookup) => request(findOrder, lookup)}
      />
    );
  }

  const { lookup, order } = found;
  return (
    <div className="flex flex-col gap-6">
      <OrderSummary order={order} notice={notice} focusRequest={focusRequest} />
      {cancelling ? (
        <CancelConfirmation
          onCancel={() => request(cancelOrder, lookup, ORDER_CANCELLED_NOTICE)}
          onKeep={() => show(lookup, order)}
        />
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row">
          {order.canCancel && (
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => {
                setNotice(null);
                setCancelling(true);
              }}
            >
              Cancel order
            </Button>
          )}
          {order.status === "cancelled" && (
            <Button asChild size="lg" className="font-bold">
              <Link href="/order">Order again</Link>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="lg"
            onClick={() => {
              setFound(null);
              setNotice(null);
            }}
          >
            Find another order
          </Button>
        </div>
      )}
    </div>
  );
}

const statusBadges: Record<
  OrderStatus,
  { label: string; variant: "default" | "primary" }
> = {
  placed: { label: "Placed", variant: "primary" },
  ready: { label: "Ready to collect", variant: "primary" },
  collected: { label: "Collected", variant: "default" },
  cancelled: { label: "Cancelled", variant: "default" },
};

function OrderSummary({
  order,
  notice,
  focusRequest,
}: {
  order: ManagedOrder;
  notice: string | null;
  focusRequest: number;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusRequest > 0) headingRef.current?.focus();
  }, [focusRequest]);

  const day = parseIsoDate(order.date);
  const place =
    locations.find((location) => location.id === order.locationId)?.name ??
    order.locationId;
  const details = [
    ["Collect from", `Hearthwick ${place}`],
    ["Day", day ? format(day, "EEEE d MMMM yyyy") : order.date],
    ["Time", formatTime(order.time)],
  ] as const;
  const badge = statusBadges[order.status];

  return (
    <section aria-labelledby="managed-order" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id="managed-order"
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-2xl font-extrabold tracking-heading"
          >
            Order{" "}
            <span className="whitespace-nowrap text-tangerine">
              {formatOrderReference(order.reference)}
            </span>
          </h2>
          <Badge variant={badge.variant} size="sm">
            {badge.label}
          </Badge>
        </div>
        <p className={`${labelClass} wrap-anywhere`}>
          Ordered by {order.guestName}
        </p>
        {/* Always rendered, so screen readers announce a new notice. */}
        <p role="status" className="font-semibold">
          {notice}
        </p>
      </div>

      <dl className="grid gap-4 sm:grid-cols-3">
        {details.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1">
            <dt className={labelClass}>{term}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2">
        <h3 id="managed-order-dishes" className={labelClass}>
          Your dishes
        </h3>
        <ul
          aria-labelledby="managed-order-dishes"
          className="flex flex-col gap-1.5 font-semibold"
        >
          {order.items.map(({ id, name, quantity }) => (
            <li key={id}>
              {quantity} × {name}
            </li>
          ))}
        </ul>
      </div>

      {!order.canCancel && !notice && (
        <p className={labelClass}>{ORDER_CLOSED_MESSAGES[order.status]}</p>
      )}
    </section>
  );
}

/**
 * Asks before cancelling, since a cancelled order can't be restored. Focus
 * moves to the question so it is read out first.
 */
function CancelConfirmation({
  onCancel,
  onKeep,
}: {
  /** Returns why it couldn't be cancelled, or `null` if it was. */
  onCancel: () => Promise<string | null>;
  onKeep: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    questionRef.current?.focus();
  }, []);

  async function cancel() {
    if (sending) return;
    setSending(true);
    setFailure(null);
    setFailure(await onCancel());
    setSending(false);
  }

  return (
    <section
      aria-labelledby="cancel-order"
      className="flex flex-col gap-4 border-t border-graphite-border pt-6"
    >
      <div className="flex flex-col gap-1.5">
        <h3
          id="cancel-order"
          ref={questionRef}
          tabIndex={-1}
          className="font-heading text-xl font-bold tracking-heading"
        >
          Cancel this order?
        </h3>
        <p className={labelClass}>
          The kitchen won&rsquo;t prepare it. This can&rsquo;t be undone.
        </p>
      </div>
      {failure && (
        <p role="alert" className="text-sm font-semibold text-tangerine">
          {failure}
        </p>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          size="lg"
          disabled={sending}
          onClick={cancel}
          className="font-bold"
        >
          {sending ? "Cancelling…" : "Yes, cancel order"}
        </Button>
        <Button type="button" variant="outline" size="lg" onClick={onKeep}>
          Keep order
        </Button>
      </div>
    </section>
  );
}
