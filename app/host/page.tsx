import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { DayNav } from "@/features/host/day-nav";
import { DaySheet } from "@/features/host/day-sheet";
import { WalkInForm } from "@/features/host/walk-in-form";
import { signOutAction } from "@/features/staff/actions";
import { requireStaff } from "@/lib/auth";
import { INSIGHTS_PATH } from "@/lib/auth/rules";
import { GUEST_DIRECTORY_PATH } from "@/lib/crm/rules";
import { ENQUIRIES_PATH } from "@/lib/enquiries/rules";
import { getDaySheet } from "@/lib/host";
import { ORDERS_PATH } from "@/lib/orders";

export const metadata: Metadata = {
  title: "Host dashboard",
  robots: { index: false, follow: false },
};

const roleNames = { host: "Host", manager: "Manager" } as const;

/**
 * The host dashboard: a location's bookings for a day, chosen with
 * `?location=` and `?date=` (today at the location by default). On today's
 * sheet, hosts also mark arrivals and seat walk-ins. Every member of staff
 * gets links to pickup orders, the guest directory and private dining
 * enquiries, and managers one to insights. The heading is in the static
 * shell; the rest depends on who is signed in and on the URL, so it streams
 * in behind `<Suspense>`. Anyone not signed in is sent to
 * `/staff/sign-in`.
 */
export default function HostPage({ searchParams }: PageProps<"/host">) {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Host dashboard
        </h1>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading bookings…</p>}
        >
          <Dashboard searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Dashboard({
  searchParams,
}: {
  searchParams: PageProps<"/host">["searchParams"];
}) {
  const member = await requireStaff();
  const sheet = await getDaySheet(await searchParams);

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-lg">
          Signed in as <strong className="font-semibold">{member.name}</strong>{" "}
          <span className="text-muted-foreground">
            · {roleNames[member.role]}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline">
            <Link href={ORDERS_PATH}>Orders</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={GUEST_DIRECTORY_PATH}>Guests</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={ENQUIRIES_PATH}>Enquiries</Link>
          </Button>
          {/* Insights are for managers; hosts aren't offered the link. */}
          {member.role === "manager" && (
            <Button asChild variant="outline">
              <Link href={INSIGHTS_PATH}>Insights</Link>
            </Button>
          )}
          <form action={signOutAction}>
            <Button type="submit" variant="outline">
              Sign out
            </Button>
          </form>
        </div>
      </div>
      <div className="rounded-banner surface-dark p-6 md:p-8">
        <DayNav
          locationId={sheet.locationId}
          date={sheet.date}
          today={sheet.today}
        />
      </div>
      {sheet.date === sheet.today && (
        <WalkInForm key={sheet.locationId} locationId={sheet.locationId} />
      )}
      <DaySheet sheet={sheet} />
    </>
  );
}
