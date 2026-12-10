import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { AccountDashboard } from "@/features/account/account-dashboard";
import { guestSignOutAction } from "@/features/account/actions";
import { getAccountOverview } from "@/lib/accounts";
import { ACCOUNT_SETTINGS_PATH } from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Your account",
  description: "Your Hearthwick bookings.",
  alternates: { canonical: "/account" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

/**
 * A signed-in guest's account: their next booking, a few counts, and
 * their bookings under tabs, found by their verified email, with change
 * and cancel. The heading is in the static shell; the
 * rest depends on who is signed in, so it streams in behind `<Suspense>`,
 * and anyone else is sent to `/sign-in`.
 */
export default function AccountPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Your account
        </h1>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading bookings…</p>}
        >
          <Account />
        </Suspense>
      </div>
    </main>
  );
}

async function Account() {
  const { guest, bookings, stats } = await getAccountOverview();

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-lg">
          Signed in as <strong className="font-semibold">{guest.name}</strong>{" "}
          <span className="text-muted-foreground">· {guest.email}</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline">
            <Link href={ACCOUNT_SETTINGS_PATH}>Account settings</Link>
          </Button>
          <form action={guestSignOutAction}>
            <Button type="submit" variant="outline">
              Sign out
            </Button>
          </form>
        </div>
      </div>
      <p className="max-w-2xl text-muted-foreground">
        Bookings made with {guest.email} appear here, including any from before
        you had an account.
      </p>
      <AccountDashboard
        bookings={bookings}
        email={guest.email}
        stats={stats}
        memberSince={guest.createdAt}
      />
    </>
  );
}
