import type { Metadata } from "next";

import { OrderFlow } from "@/features/order/order-flow";
import { siteName } from "@/lib/data/site";
import { openGraphDefaults } from "@/lib/seo";

const title = "Order pickup";
const description =
  "Order from the Hearthwick menu, choose a pickup time and pay when you collect. Diets and allergens are listed for every dish.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/order" },
  openGraph: {
    ...openGraphDefaults,
    title: `${title} · ${siteName}`,
    description,
    url: "/order",
  },
};

/**
 * Ordering food for pickup. The menu is prerendered; the basket comes from
 * the browser, and the pickup times from the database once it loads.
 */
export default function OrderPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container pt-8 pb-16 md:pt-12 md:pb-22">
        <OrderFlow />
      </div>
    </main>
  );
}
