import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PhotoLayout } from "@/components/photo-layout";
import { RedirectIfSignedIn } from "@/features/account/redirect-if-signed-in";
import { GuestSignInForm } from "@/features/account/sign-in-form";
import { GUEST_SIGN_UP_PATH } from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Hearthwick account.",
  alternates: { canonical: "/sign-in" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

const linkClass = "font-semibold text-foreground underline underline-offset-4";

/** Guest sign-in. The form is static; only the signed-in check streams. */
export default function GuestSignInPage() {
  return (
    <main id="main-content" className="flex-1">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <PhotoLayout room="riverside">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Sign in
          </h1>
          <p className="text-lg text-muted-foreground">
            New here?{" "}
            <Link href={GUEST_SIGN_UP_PATH} className={linkClass}>
              Create an account
            </Link>
            . Booked without one? You can still{" "}
            <Link href="/manage-booking" className={linkClass}>
              manage your booking
            </Link>{" "}
            with your reference and email.
          </p>
        </div>
        <div className="w-full max-w-xl rounded-banner surface-dark p-6 md:p-8">
          <GuestSignInForm />
        </div>
      </PhotoLayout>
    </main>
  );
}
