import type { Metadata } from "next";
import Link from "next/link";

import { PhotoLayout } from "@/components/photo-layout";
import { SignInForm } from "@/features/staff/sign-in-form";

export const metadata: Metadata = {
  title: "Staff sign in",
  description: "Sign in to the Hearthwick host dashboard.",
  alternates: { canonical: "/staff/sign-in" },
  // For staff only, so kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

/** Staff sign-in. Static: the form posts to a Server Action. */
export default function SignInPage() {
  return (
    <main id="main-content" className="flex-1">
      <PhotoLayout room="downtown">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Staff sign in
          </h1>
          <p className="text-lg text-muted-foreground">
            For Hearthwick hosts and managers. Booked a table? You don&rsquo;t
            need an account:{" "}
            <Link
              href="/manage-booking"
              className="font-semibold text-foreground underline underline-offset-4"
            >
              manage your booking
            </Link>{" "}
            with your reference and email.
          </p>
        </div>
        <div className="w-full max-w-xl rounded-banner surface-dark p-6 md:p-8">
          <SignInForm />
        </div>
      </PhotoLayout>
    </main>
  );
}
