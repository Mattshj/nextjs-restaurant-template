import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EnquiryFilter, EnquiryList } from "@/features/enquiries/enquiry-list";
import { requireStaff } from "@/lib/auth";
import { getEnquiries } from "@/lib/enquiries";

export const metadata: Metadata = {
  title: "Enquiries",
  robots: { index: false, follow: false },
};

/**
 * Private dining enquiries, for staff: new ones first, filtered with
 * `?status=` and paged with `?cursor=`. The heading is in the static
 * shell; the list depends on who is signed in and on the URL, so it
 * streams in behind `<Suspense>`. Anyone not signed in is sent to
 * `/staff/sign-in`.
 */
export default function EnquiriesPage({
  searchParams,
}: PageProps<"/host/enquiries">) {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <Link
          href="/host"
          className="w-fit text-sm font-semibold underline underline-offset-4"
        >
          ← Host dashboard
        </Link>
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Enquiries
          </h1>
          <p className="text-lg text-muted-foreground">
            Private dining requests from the website. Reply by email or phone,
            then mark where each one stands: changing a status doesn&rsquo;t
            message the guest.
          </p>
        </div>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading enquiries…</p>}
        >
          <Enquiries searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Enquiries({
  searchParams,
}: {
  searchParams: PageProps<"/host/enquiries">["searchParams"];
}) {
  await requireStaff();
  const page = await getEnquiries(await searchParams);
  return (
    <>
      <EnquiryFilter status={page.status} counts={page.counts} />
      <EnquiryList page={page} />
    </>
  );
}
