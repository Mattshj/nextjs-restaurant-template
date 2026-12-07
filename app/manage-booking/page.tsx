import type { Metadata } from "next";
import { Suspense } from "react";

import { ManageBooking } from "@/features/manage-booking/manage-booking";
import { UrlManageBooking } from "@/features/manage-booking/url-manage-booking";
import { siteName } from "@/lib/data/site";
import { openGraphDefaults } from "@/lib/seo";

const title = "Manage your booking";
const description =
  "Change the date, time or party size of your Hearthwick booking, or cancel it, with your booking reference and email.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/manage-booking" },
  openGraph: {
    ...openGraphDefaults,
    title: `${title} · ${siteName}`,
    description,
    url: "/manage-booking",
  },
};

/**
 * Change or cancel a booking. The flow reads `?reference=`, so it renders
 * on the client inside `<Suspense>`; the fallback is the same empty lookup
 * form, so the prerendered page already looks finished.
 */
export default function ManageBookingPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:gap-10 md:py-16">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Manage your booking
          </h1>
          <p className="text-lg text-muted-foreground">
            Change the date, time or party size, or cancel if your plans have
            changed. Changes can be made online until your booking starts.
          </p>
        </div>
        <div className="flex flex-col gap-6 rounded-banner surface-dark p-6 md:p-8">
          <Suspense fallback={<ManageBooking />}>
            <UrlManageBooking />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
