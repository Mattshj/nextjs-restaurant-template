import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PhotoLayout } from "@/components/photo-layout";
import { ResetPasswordForm } from "@/features/account/password-forms";
import { FORGOT_PASSWORD_PATH } from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Choose a new password",
  description: "Set a new password for your Hearthwick account.",
  alternates: { canonical: "/reset-password" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

const linkClass = "font-semibold text-foreground underline underline-offset-4";

/**
 * Where the link in a password reset email leads. The token comes from
 * `?token=`, read on the server inside `<Suspense>`, so the form works
 * before hydration. Opening the link changes nothing; the form does.
 */
export default function ResetPasswordPage({
  searchParams,
}: PageProps<"/reset-password">) {
  return (
    <main id="main-content" className="flex-1">
      <PhotoLayout room="riverside">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          Choose a new password
        </h1>
        <Suspense fallback={null}>
          <Reset searchParams={searchParams} />
        </Suspense>
      </PhotoLayout>
    </main>
  );
}

async function Reset({
  searchParams,
}: {
  searchParams: PageProps<"/reset-password">["searchParams"];
}) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token) {
    return (
      <p className="max-w-2xl text-lg text-muted-foreground">
        Open this page from the link in your reset email, or{" "}
        <Link href={FORGOT_PASSWORD_PATH} className={linkClass}>
          ask for a new link
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-lg text-muted-foreground">
        Choosing a new password signs you out everywhere, then signs you in
        here.
      </p>
      <div className="w-full max-w-xl rounded-banner surface-dark p-6 md:p-8">
        <ResetPasswordForm token={token} />
      </div>
    </div>
  );
}
