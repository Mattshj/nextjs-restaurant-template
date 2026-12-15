import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PhotoLayout } from "@/components/photo-layout";
import { RedirectIfSignedIn } from "@/features/account/redirect-if-signed-in";
import { SignUpForm } from "@/features/account/sign-up-form";
import { GUEST_SIGN_IN_PATH } from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Create a Hearthwick account to see your bookings in one place.",
  alternates: { canonical: "/sign-up" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

/** Guest sign-up. The form is static; only the signed-in check streams. */
export default function SignUpPage() {
  return (
    <main id="main-content" className="flex-1">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <PhotoLayout room="riverside">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Create an account
          </h1>
          <p className="text-lg text-muted-foreground">
            You don&rsquo;t need an account to book. With one, your bookings are
            in one place. Already have one?{" "}
            <Link
              href={GUEST_SIGN_IN_PATH}
              className="font-semibold text-foreground underline underline-offset-4"
            >
              Sign in
            </Link>
            .
          </p>
        </div>
        <div className="w-full max-w-xl rounded-banner surface-dark p-6 md:p-8">
          <SignUpForm />
        </div>
      </PhotoLayout>
    </main>
  );
}
