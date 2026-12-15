import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { MobileNavLink } from "@/components/mobile-nav";
import { getCurrentGuest } from "@/lib/accounts";
import { accountLink, signInLink } from "@/lib/data/site";
import type { NavLink } from "@/lib/types";

/*
 * The header's account link: "Sign in", or "Your account" for a signed-in
 * guest. Reading the session makes it per request, so each link sits in
 * `<Suspense>` with the "Sign in" version as its fallback, and the rest of
 * every page stays prerendered. Only the links wait: anything with state,
 * such as the mobile drawer, stays outside the boundary, or it would be
 * remounted (and closed) when the session arrives.
 */

/**
 * The header is on every page, so a session that can't be read (the
 * database is down) gives the signed-out link rather than an error that
 * would take the whole site with it. Pages that need the guest still fail.
 */
async function currentAccountLink(): Promise<NavLink> {
  try {
    const guest = await getCurrentGuest();
    return guest?.emailVerified ? accountLink : signInLink;
  } catch (error) {
    // Next.js signals "render this per request" by throwing.
    unstable_rethrow(error);
    console.error("The header couldn't read the guest's session.", error);
    return signInLink;
  }
}

/** The header's inline account link, shown from `lg` up. */
export function HeaderAccountLink({ link }: { link: NavLink }) {
  return (
    <Link
      href={link.href}
      className="hidden px-2 py-3 text-ui font-medium hover:underline lg:block"
    >
      {link.label}
    </Link>
  );
}

/** {@link HeaderAccountLink} for whoever is signed in. */
export async function CurrentHeaderAccountLink() {
  return <HeaderAccountLink link={await currentAccountLink()} />;
}

/** The drawer's account link for whoever is signed in. */
export async function CurrentMobileNavLink() {
  return <MobileNavLink link={await currentAccountLink()} />;
}
