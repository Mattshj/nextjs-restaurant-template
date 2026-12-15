"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { formatTime, parseIsoDate } from "@/lib/booking";
import {
  MANAGE_ORDER_PATH,
  PICKUP_NOTICE_MINUTES,
  formatOrderReference,
} from "@/lib/orders";
import type { PlacedOrder } from "@/lib/types";

type OrderConfirmationProps = {
  order: PlacedOrder;
  locationName: string;
  onOrderAgain: () => void;
};

/**
 * Shown in place of the order page once an order is placed: the reference,
 * and what to collect, where and when. Focus moves to its heading, since
 * the button pressed no longer exists.
 */
export function OrderConfirmation({
  order,
  locationName,
  onOrderAgain,
}: OrderConfirmationProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const day = parseIsoDate(order.date);
  const details = [
    ["Collect from", `Hearthwick ${locationName}`],
    ["Day", day ? format(day, "EEEE d MMMM yyyy") : order.date],
    ["Time", formatTime(order.time)],
  ] as const;

  return (
    <div className="flex flex-col gap-8 rounded-banner surface-dark p-6 md:p-10">
      <div className="flex flex-col gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="scroll-mt-12 font-heading text-4xl font-extrabold tracking-display wrap-anywhere md:text-5xl"
        >
          Order placed, {order.guestName}
        </h1>
        <p className="max-w-2xl text-lg text-muted-on-graphite">
          Your order reference is{" "}
          <strong className="font-heading text-xl font-extrabold tracking-wide whitespace-nowrap text-tangerine">
            {formatOrderReference(order.reference)}
          </strong>
          . Give it when you collect, and pay then. A confirmation is on its way
          to <span className="wrap-anywhere">{order.guestEmail}</span>.
        </p>
      </div>

      <div className="grid gap-8 border-y border-graphite-border py-8 md:grid-cols-2">
        <dl className="flex flex-col gap-4">
          {details.map(([term, value]) => (
            <div key={term} className="flex flex-col gap-1">
              <dt className="text-sm font-semibold text-muted-on-graphite">
                {term}
              </dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <section
          aria-labelledby="ordered-title"
          className="flex flex-col gap-2"
        >
          <h2
            id="ordered-title"
            className="text-sm font-semibold text-muted-on-graphite"
          >
            Your dishes
          </h2>
          <ul className="flex flex-col gap-1.5 font-semibold">
            {order.items.map(({ id, name, quantity }) => (
              <li key={id}>
                {quantity} × {name}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="flex flex-col items-start gap-5">
        <p className="max-w-2xl text-muted-on-graphite">
          If your plans change, you can cancel online until{" "}
          {PICKUP_NOTICE_MINUTES} minutes before your pickup time. To change
          your order, contact the restaurant with your reference.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" onClick={onOrderAgain}>
            Place another order
          </Button>
          <Button asChild variant="ghost">
            <Link href={`${MANAGE_ORDER_PATH}?reference=${order.reference}`}>
              Manage this order
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
