import type { Metadata } from "next";
import Link from "next/link";

import { PhotoLayout } from "@/components/photo-layout";
import { ForgotPasswordForm } from "@/features/account/password-forms";
import {
  GUEST_SIGN_IN_PATH,
  PASSWORD_RESET_LINK_MINUTES,
} from "@/lib/accounts/rules";

export const metadata: Metadata = {
  title: "Forgot your password?",
  description: "Get a link to reset the password for your Hearthwick account.",
  alternates: { canonical: "/forgot-password" },
  // Account pages are kept out of search results and the sitemap.
  robots: { index: false, follow: false },
};

const linkClass = "font-semibold text-foreground underline underline-offset-4";

/**
 * Asks for a password reset link. Static: the form posts to a Server
 * Action, which answers the same whether or not the email has an account.
 */
export default function ForgotPasswordPage() {
  return (
    <main id="main-content" className="flex-1">
      <PhotoLayout room="riverside">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
            Forgot your password?
          </h1>
          <p className="text-lg text-muted-foreground">
            Enter the email for your account and we&rsquo;ll send a link to
            choose a new password. It works for {PASSWORD_RESET_LINK_MINUTES}{" "}
            minutes. Remembered it?{" "}
            <Link href={GUEST_SIGN_IN_PATH} className={linkClass}>
              Sign in
            </Link>
            .
          </p>
        </div>
        <div className="w-full max-w-xl rounded-banner surface-dark p-6 md:p-8">
          <ForgotPasswordForm />
        </div>
      </PhotoLayout>
    </main>
  );
}
