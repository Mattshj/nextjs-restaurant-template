import Link from "next/link";

import { MobileNav } from "@/components/mobile-nav";
import { getCurrentGuest } from "@/lib/accounts";
import { accountLink, signInLink } from "@/lib/data/site";
import type { NavLink } from "@/lib/types";

/*
 * The header's account link: "Sign in", or "Your account" for a signed-in
 * guest. Reading the session makes it per request, so each piece sits in
 * `<Suspense>` with the "Sign in" version as its fallback, and the rest of
 * every page stays prerendered.
 */

async function currentAccountLink(): Promise<NavLink> {
  const guest = await getCurrentGuest();
  return guest?.emailVerified ? accountLink : signInLink;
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

/** {@link MobileNav} with the account link for whoever is signed in. */
export async function CurrentMobileNav() {
  return <MobileNav accountLink={await currentAccountLink()} />;
}
