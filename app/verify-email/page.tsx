import type { Metadata } from "next";
import { Suspense } from "react";

import { PhotoLayout } from "@/components/photo-layout";
import { NewLinkForm } from "@/features/account/new-link-form";
import { VerifyEmailForm } from "@/features/account/verify-email-form";
import { VERIFICATION_LINK_LIFETIME } from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Confirm your email",
  description: "Confirm the email address for your Hearthwick account.",
  alternates: { canonical: "/verify-email" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

const panelClass = "w-full max-w-xl rounded-banner surface-dark p-6 md:p-8";

/**
 * Where the link in a verification email leads. Opening it changes
 * nothing: the guest presses "Confirm my email", which posts the token to
 * a Server Action. The token comes from `?token=`, read on the server
 * inside `<Suspense>`, so the button works before hydration. Without one,
 * or once a link has failed, the guest can ask for a new link.
 */
export default function VerifyEmailPage({
  searchParams,
}: PageProps<"/verify-email">) {
  return (
    <main id="main-content" className="flex-1">
      <PhotoLayout room="riverside">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Confirm your email
        </h1>
        <Suspense fallback={null}>
          <Confirm searchParams={searchParams} />
        </Suspense>
        <section
          aria-labelledby="new-link-heading"
          className="flex flex-col gap-4"
        >
          <h2
            id="new-link-heading"
            className="font-heading text-2xl font-bold tracking-heading"
          >
            Need a new link?
          </h2>
          <p className="max-w-2xl text-lg text-muted-foreground">
            Links work for {VERIFICATION_LINK_LIFETIME}. Enter the email you
            signed up with and we&rsquo;ll send another.
          </p>
          <div className={panelClass}>
            <NewLinkForm />
          </div>
        </section>
      </PhotoLayout>
    </main>
  );
}

async function Confirm({
  searchParams,
}: {
  searchParams: PageProps<"/verify-email">["searchParams"];
}) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token) return null;
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-lg text-muted-foreground">
        Press the button to confirm your email address and sign in.
      </p>
      <div className={panelClass}>
        <VerifyEmailForm token={token} />
      </div>
    </div>
  );
}
