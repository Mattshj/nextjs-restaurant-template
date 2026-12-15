import { format } from "date-fns";

import { Badge } from "@/components/ui/badge";
import { formatTime, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { DayOrders } from "@/lib/host";
import {
  countDishes,
  formatDishCount,
  formatOrderReference,
} from "@/lib/orders";
import type { DayOrder, OrderStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

import { OrderControls } from "./order-controls";

/**
 * One location's pickup orders for one day, grouped by pickup time: the
 * reference, who it's for, every dish and any special requests. Staff mark
 * each order ready, then collected, or cancel it; the last move says who
 * made it, or that the guest cancelled. Finished orders stay listed, muted.
 */
export function OrderList({ day }: { day: DayOrders }) {
  const { locationId, date, today, orders } = day;
  const locationName =
    locations.find((location) => location.id === locationId)?.name ??
    locationId;
  const parsed = parseIsoDate(date);
  const times = [...new Set(orders.map((order) => order.time))];

  return (
    <section aria-labelledby="orders-title" className="flex flex-col gap-8">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id="orders-title"
            className="font-heading text-2xl font-extrabold tracking-heading"
          >
            {locationName} ·{" "}
            {parsed ? format(parsed, "EEEE d MMMM yyyy") : date}
          </h2>
          {date === today && (
            <Badge variant="primary" size="sm">
              Today
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground">{summarise(orders)}</p>
      </div>

      {orders.length === 0 && (
        <p className="rounded-card bg-card p-6 text-muted-foreground">
          No pickup orders for this day yet.
        </p>
      )}
      {times.map((time) => (
        <section
          key={time}
          aria-labelledby={`orders-${time}`}
          className="flex flex-col gap-4"
        >
          <h3
            id={`orders-${time}`}
            className="font-heading text-xl font-bold tracking-heading"
          >
            {formatTime(time)}
          </h3>
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {orders
              .filter((order) => order.time === time)
              .map((order) => (
                <li key={order.id}>
                  <OrderCard order={order} due={date <= today} />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

const statusBadges: Record<
  OrderStatus,
  { label: string; variant: "subtle" | "primary" | "secondary" }
> = {
  placed: { label: "Placed", variant: "subtle" },
  ready: { label: "Ready", variant: "primary" },
  collected: { label: "Collected", variant: "secondary" },
  cancelled: { label: "Cancelled", variant: "secondary" },
};

function OrderCard({ order, due }: { order: DayOrder; due: boolean }) {
  const reference = formatOrderReference(order.reference);
  const done = order.status === "collected" || order.status === "cancelled";
  const badge = statusBadges[order.status];

  return (
    <article
      aria-label={`Order ${reference}`}
      className={cn(
        "flex h-full flex-col gap-4 rounded-card bg-card p-5",
        done && "text-muted-foreground",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h4 className="font-semibold wrap-anywhere">{order.guestName}</h4>
          <p className="text-sm text-muted-foreground">
            <a
              href={`tel:${order.guestPhone.replace(/[^\d+]/g, "")}`}
              className="underline underline-offset-2"
            >
              {order.guestPhone}
            </a>
            {" · "}
            <span className="whitespace-nowrap">{reference}</span>
          </p>
        </div>
        <Badge variant={badge.variant} size="sm">
          {badge.label}
        </Badge>
      </div>

      <ul aria-label="Dishes" className="flex flex-col gap-1">
        {order.items.map((item) => (
          <li key={item.id}>
            <span className="font-semibold tabular-nums">
              {item.quantity} ×
            </span>{" "}
            {item.name}
          </li>
        ))}
      </ul>

      {order.notes && (
        <p className="rounded-lg bg-background px-3.5 py-2.5 text-sm wrap-anywhere whitespace-pre-line">
          <span className="font-semibold">Special requests:</span> {order.notes}
        </p>
      )}

      <div className="mt-auto flex flex-col gap-3">
        {(order.cancelledByGuest || order.movedBy) && (
          <p className="text-sm text-muted-foreground">
            {badge.label} by{" "}
            {order.cancelledByGuest ? "the guest" : order.movedBy}
          </p>
        )}
        <OrderControls order={order} due={due} />
      </div>
    </article>
  );
}

/**
 * E.g. "3 orders · 8 dishes · 1 ready · 1 cancelled". Cancelled orders
 * aren't counted as orders, and nor are their dishes.
 */
function summarise(orders: DayOrder[]) {
  const kept = orders.filter((order) => order.status !== "cancelled");
  const dishes = kept.reduce((sum, { items }) => sum + countDishes(items), 0);
  const parts = [
    `${kept.length} ${kept.length === 1 ? "order" : "orders"}`,
    formatDishCount(dishes),
  ];
  for (const status of ["ready", "collected", "cancelled"] as const) {
    const count = orders.filter((order) => order.status === status).length;
    if (count > 0) parts.push(`${count} ${status}`);
  }
  return parts.join(" · ");
}
