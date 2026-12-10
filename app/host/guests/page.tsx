import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { GuestDirectory } from "@/features/crm/guest-directory";
import { GuestSearchForm } from "@/features/crm/guest-search-form";
import { searchGuests } from "@/lib/crm";
import { guestProfileHref } from "@/lib/crm/rules";

export const metadata: Metadata = {
  title: "Guests",
  robots: { index: false, follow: false },
};

/**
 * The guest directory, for staff: every guest who has booked, most
 * recently seated first, searched with `?q=` and paged with `?cursor=`.
 * The heading and the search form are in the static shell, so the form
 * is never remounted by a search; the list depends on who is signed in
 * and on the URL, so it streams in behind `<Suspense>`. A booking
 * reference goes straight to its guest's profile. Anyone not signed in is
 * sent to `/staff/sign-in`.
 */
export default function GuestsPage({
  searchParams,
}: PageProps<"/host/guests">) {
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
          Guests
        </h1>
        <GuestSearchForm />
        <Suspense
          fallback={<p className="text-muted-foreground">Loading guests…</p>}
        >
          <Directory searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Directory({
  searchParams,
}: {
  searchParams: PageProps<"/host/guests">["searchParams"];
}) {
  const result = await searchGuests(await searchParams);
  if (result.kind === "reference") redirect(guestProfileHref(result.profileId));
  return <GuestDirectory {...result} />;
}
