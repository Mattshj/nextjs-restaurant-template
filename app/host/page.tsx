import type { Metadata } from "next";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/staff/actions";
import { requireStaff } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Host dashboard",
  robots: { index: false, follow: false },
};

const roleNames = { host: "Host", manager: "Manager" } as const;

/**
 * The host dashboard, for signed-in staff. The heading is in the static
 * shell; what depends on who is signed in streams in behind `<Suspense>`,
 * and `requireStaff` sends anyone else to `/sign-in`.
 */
export default function HostPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:py-16">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Host dashboard
        </h1>
        <Suspense
          fallback={<p className="text-muted-foreground">Checking sign-in…</p>}
        >
          <SignedInStaff />
        </Suspense>
      </div>
    </main>
  );
}

async function SignedInStaff() {
  const member = await requireStaff();

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-lg">
        Signed in as <strong className="font-semibold">{member.name}</strong>{" "}
        <span className="text-muted-foreground">
          · {roleNames[member.role]}
        </span>
      </p>
      <form action={signOutAction}>
        <Button type="submit" variant="outline">
          Sign out
        </Button>
      </form>
    </div>
  );
}
