import { ACCOUNT_PATH, GUEST_SIGN_IN_PATH } from "@/lib/accounts/rules";
import { STAFF_SIGN_IN_PATH } from "@/lib/auth/rules";
import type { NavLink } from "@/lib/types";

export const siteName = "Hearthwick";

/** In-page anchor of the booking panel; every "Book a table" CTA points here. */
export const bookingHref = "/#book";

/**
 * The booking panel with a past booking's location and party size chosen,
 * for "Book again".
 */
export function bookAgainHref({
  locationId,
  partySize,
}: {
  locationId: string;
  partySize: number;
}): string {
  const params = new URLSearchParams({
    location: locationId,
    party: String(partySize),
  });
  return `/?${params.toString()}#book`;
}

/**
 * Main navigation. Items with a homepage section link to it; the rest point
 * at routes that will be built in later issues.
 */
export const mainNav = [
  { label: "Menu", href: "/#menu" },
  { label: "Locations", href: "/#locations" },
  { label: "Private dining", href: "/#private-dining" },
  { label: "Order pickup", href: "/order" },
] as const satisfies readonly NavLink[];

export const signInLink = {
  label: "Sign in",
  href: GUEST_SIGN_IN_PATH,
} as const satisfies NavLink;

/** Replaces {@link signInLink} for a signed-in guest. */
export const accountLink = {
  label: "Your account",
  href: ACCOUNT_PATH,
} as const satisfies NavLink;

export const footerNav = [
  { label: "Manage a booking", href: "/manage-booking" },
  { label: "Careers", href: "/careers" },
  { label: "Gift cards", href: "/gift-cards" },
  { label: "Accessibility", href: "/accessibility" },
  { label: "Staff sign in", href: STAFF_SIGN_IN_PATH },
] as const satisfies readonly NavLink[];
