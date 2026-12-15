import type { Metadata } from "next";
import Link from "next/link";

import { MessagePage } from "@/components/message-page";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

/** Shown for any address that isn't a page, in the site's own layout. */
export default function NotFound() {
  return (
    <MessagePage
      title="That’s not on the menu"
      actions={
        <>
          <Button asChild size="lg">
            <Link href="/">Go to the homepage</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href="/menu">See the menu</Link>
          </Button>
        </>
      }
    >
      <p>
        We couldn’t find that page. The link may be old, or the address may have
        a typo. To find a booking, use{" "}
        <Link
          href="/manage-booking"
          className="font-semibold text-foreground underline underline-offset-4"
        >
          Manage a booking
        </Link>
        .
      </p>
    </MessagePage>
  );
}
