import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { InsightsNav } from "@/features/host/insights/insights-nav";
import { InsightsView } from "@/features/host/insights/insights-view";
import { requireStaff } from "@/lib/auth";
import { MANAGERS_ONLY_MESSAGE } from "@/lib/auth/rules";
import { getInsights } from "@/lib/host";

export const metadata: Metadata = {
  title: "Insights",
  robots: { index: false, follow: false },
};

/**
 * Manager insights: a location's covers, no-shows, cancellations, lead
 * time and busy times over a range of days, chosen with `?location=`,
 * `?from=` and `?to=` (the last 28 days by default). The heading is in the
 * static shell; the rest depends on who is signed in, so it streams in
 * behind `<Suspense>`. Anyone not signed in is sent to `/staff/sign-in`; a
 * host sees "Managers only", since signing in again wouldn't help.
 */
export default function InsightsPage({
  searchParams,
}: PageProps<"/host/insights">) {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Insights
        </h1>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading insights…</p>}
        >
          <Insights searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Insights({
  searchParams,
}: {
  searchParams: PageProps<"/host/insights">["searchParams"];
}) {
  const member = await requireStaff();
  const back = (
    <Button asChild variant="outline">
      <Link href="/host">Back to the day sheet</Link>
    </Button>
  );

  if (member.role !== "manager") {
    return (
      <section
        aria-labelledby="managers-only"
        className="flex flex-col items-start gap-4 rounded-card bg-card p-6 md:p-8"
      >
        <h2
          id="managers-only"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          Managers only
        </h2>
        <p className="max-w-xl text-muted-foreground">
          {MANAGERS_ONLY_MESSAGE} You&apos;re signed in as {member.name}, a
          host: ask a manager if you need these numbers.
        </p>
        {back}
      </section>
    );
  }

  // Checks the role again itself, as every manager data function does.
  const insights = await getInsights(await searchParams);
  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-lg">
          Signed in as <strong className="font-semibold">{member.name}</strong>{" "}
          <span className="text-muted-foreground">· Manager</span>
        </p>
        {back}
      </div>
      <div className="rounded-banner surface-dark p-6 md:p-8">
        <InsightsNav
          locationId={insights.locationId}
          from={insights.from}
          to={insights.to}
          today={insights.today}
        />
      </div>
      <InsightsView insights={insights} />
    </>
  );
}
