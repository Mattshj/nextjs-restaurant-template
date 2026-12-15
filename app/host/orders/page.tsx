import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DayNav } from "@/features/host/day-nav";
import { OrderList } from "@/features/host/order-list";
import { getDayOrders } from "@/lib/host";
import { ORDERS_PATH } from "@/lib/orders";

export const metadata: Metadata = {
  title: "Pickup orders",
  robots: { index: false, follow: false },
};

/**
 * A location's pickup orders for a day, for staff, chosen with `?location=`
 * and `?date=` like the dashboard (today at the location by default). The
 * heading is in the static shell; the orders depend on who is signed in and
 * on the URL, so they stream in behind `<Suspense>`. Anyone not signed in
 * is sent to `/staff/sign-in`.
 */
export default function OrdersPage({
  searchParams,
}: PageProps<"/host/orders">) {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <Link
          href="/host"
          className="w-fit text-sm font-semibold underline underline-offset-4"
        >
          ← Host dashboard
        </Link>
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Pickup orders
        </h1>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading orders…</p>}
        >
          <Orders searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Orders({
  searchParams,
}: {
  searchParams: PageProps<"/host/orders">["searchParams"];
}) {
  const day = await getDayOrders(await searchParams);

  return (
    <>
      <div className="rounded-banner surface-dark p-6 md:p-8">
        <DayNav
          locationId={day.locationId}
          date={day.date}
          today={day.today}
          path={ORDERS_PATH}
        />
      </div>
      <OrderList day={day} />
    </>
  );
}
