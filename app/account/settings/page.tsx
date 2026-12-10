import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  ChangePasswordForm,
  DeleteAccountForm,
  PreferencesForm,
  ProfileForm,
} from "@/features/account/settings-forms";
import { signOutEverywhereAction } from "@/features/account/settings-actions";
import { requireGuest } from "@/lib/accounts";
import { ACCOUNT_PATH } from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Account settings",
  description:
    "Your Hearthwick account details, preferences, password and sessions.",
  alternates: { canonical: "/account/settings" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

const linkClass = "font-semibold text-foreground underline underline-offset-4";
const panelClass = "w-full max-w-xl rounded-banner surface-dark p-6 md:p-8";

/**
 * A signed-in guest's settings: details, password, signing out
 * everywhere and deleting the account. The heading is in the static
 * shell; the rest needs the session, so it streams in behind
 * `<Suspense>`, and anyone else is sent to `/sign-in`.
 */
export default function AccountSettingsPage() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-8 py-12 md:gap-10 md:py-16">
        <div className="flex flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Account settings
          </h1>
          <p className="text-lg text-muted-foreground">
            <Link href={ACCOUNT_PATH} className={linkClass}>
              Back to your bookings
            </Link>
          </p>
        </div>
        <Suspense
          fallback={<p className="text-muted-foreground">Loading settings…</p>}
        >
          <Settings />
        </Suspense>
      </div>
    </main>
  );
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="font-heading text-2xl font-bold tracking-heading">
        {title}
      </h2>
      {intro && <p className="max-w-2xl text-muted-foreground">{intro}</p>}
      <div className={panelClass}>{children}</div>
    </section>
  );
}

async function Settings() {
  const guest = await requireGuest();

  return (
    <div className="flex flex-col gap-12">
      <Section
        id="details-heading"
        title="Your details"
        intro={
          <>
            Your email, <strong className="font-semibold">{guest.email}</strong>
            , can&rsquo;t be changed: your bookings are found by it.
          </>
        }
      >
        <ProfileForm name={guest.name} phone={guest.phone} />
      </Section>

      <Section
        id="preferences-heading"
        title="Preferences"
        intro="Reminders, and where and for how many the booking form starts."
      >
        <PreferencesForm preferences={guest.preferences} />
      </Section>

      <Section
        id="password-heading"
        title="Password"
        intro="Changing it signs you out everywhere else."
      >
        <ChangePasswordForm />
      </Section>

      <Section
        id="sessions-heading"
        title="Sign out everywhere"
        intro="Ends every session, on this device and any other."
      >
        <form action={signOutEverywhereAction}>
          <Button type="submit" variant="outline" size="lg">
            Sign out everywhere
          </Button>
        </form>
      </Section>

      <Section
        id="delete-heading"
        title="Delete your account"
        intro="This removes your account for good. Your bookings stay with the restaurant, and you can still manage them with the reference and your email."
      >
        <DeleteAccountForm />
      </Section>
    </div>
  );
}
