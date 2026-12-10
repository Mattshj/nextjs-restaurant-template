import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { GuestProfile } from "@/features/crm/guest-profile";
import { getGuestProfile } from "@/lib/crm";

export const metadata: Metadata = {
  title: "Guest profile",
  robots: { index: false, follow: false },
};

/**
 * A guest's profile, for staff: who they are, how often they come, and
 * their bookings with each one's history. The heading and the way back
 * are in the static shell; the profile depends on who is signed in and on
 * the URL, so it streams in behind `<Suspense>`. Anyone not signed in is
 * sent to `/staff/sign-in`, and an unknown id gives the not-found page.
 */
export default function GuestProfilePage({
  params,
}: PageProps<"/host/guests/[id]">) {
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
          Guest profile
        </h1>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading profile…</p>}
        >
          <Profile params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function Profile({
  params,
}: {
  params: PageProps<"/host/guests/[id]">["params"];
}) {
  const { id } = await params;
  const profile = await getGuestProfile(id);
  if (!profile) notFound();
  return <GuestProfile profile={profile} />;
}
