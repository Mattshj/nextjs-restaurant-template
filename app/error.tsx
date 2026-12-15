"use client";

import Link from "next/link";

import { MessagePage } from "@/components/message-page";
import { Button } from "@/components/ui/button";

/**
 * Shown in place of a page that failed unexpectedly. The header and footer
 * stay. It never shows the error itself: Next.js logs that on the server.
 */
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <MessagePage
      title="Something went wrong"
      actions={
        <>
          <Button size="lg" onClick={() => retry()}>
            Try again
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href="/">Go to the homepage</Link>
          </Button>
        </>
      }
    >
      <title>Something went wrong · Hearthwick</title>
      <p role="alert">
        This page didn’t load. It’s a problem on our side, and trying again
        often helps. If you were booking, check{" "}
        <Link
          href="/manage-booking"
          className="font-semibold text-foreground underline underline-offset-4"
        >
          Manage a booking
        </Link>{" "}
        before you book again.
      </p>
    </MessagePage>
  );
}
