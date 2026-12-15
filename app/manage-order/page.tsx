import type { Metadata } from "next";
import { Suspense } from "react";

import { ManageOrder } from "@/features/manage-order/manage-order";
import { UrlManageOrder } from "@/features/manage-order/url-manage-order";
import { siteName } from "@/lib/data/site";
import { MANAGE_ORDER_PATH, PICKUP_NOTICE_MINUTES } from "@/lib/orders";
import { openGraphDefaults } from "@/lib/seo";

const title = "Manage your order";
const description =
  "Check on your Hearthwick pickup order, or cancel it, with your order reference and email.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: MANAGE_ORDER_PATH },
  openGraph: {
    ...openGraphDefaults,
    title: `${title} · ${siteName}`,
    description,
    url: MANAGE_ORDER_PATH,
  },
};

/**
 * Find or cancel a pickup order. The flow reads `?reference=`, so it
 * renders on the client inside `<Suspense>`; the fallback is the same empty
 * lookup form, so the prerendered page already looks finished.
 */
export default function ManageOrderPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:gap-10 md:py-16">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Manage your order
          </h1>
          <p className="text-lg text-muted-foreground">
            Check on a pickup order, or cancel it if your plans have changed.
            You can cancel online until {PICKUP_NOTICE_MINUTES} minutes before
            your pickup time.
          </p>
        </div>
        <div className="flex flex-col gap-6 rounded-banner surface-dark p-6 md:p-8">
          <Suspense fallback={<ManageOrder />}>
            <UrlManageOrder />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
