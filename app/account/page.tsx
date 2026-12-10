import type { Metadata } from "next";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { guestSignOutAction } from "@/features/account/actions";
import { requireGuest } from "@/lib/accounts";

export const metadata: Metadata = {
  title: "Your account",
  description: "Your Hearthwick account.",
  alternates: { canonical: "/account" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

/**
 * A signed-in guest's account. The heading is in the static shell; who is
 * signed in streams in behind `<Suspense>`, and anyone else is sent to
 * `/sign-in`.
 */
export default function AccountPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Your account
        </h1>
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
          <Account />
        </Suspense>
      </div>
    </main>
  );
}

async function Account() {
  const guest = await requireGuest();

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-lg">
        Signed in as <strong className="font-semibold">{guest.name}</strong>{" "}
        <span className="text-muted-foreground">· {guest.email}</span>
      </p>
      <form action={guestSignOutAction}>
        <Button type="submit" variant="outline">
          Sign out
        </Button>
      </form>
    </div>
  );
}
