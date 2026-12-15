"use client";

import { MessagePage } from "@/components/message-page";
import { Button } from "@/components/ui/button";

import "./globals.css";

/**
 * Replaces the whole document when the root layout itself fails, e.g. the
 * header can't read the session. The layout's fonts and header aren't
 * available here, and the link home is a full page load on purpose.
 */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">
        <title>Something went wrong · Hearthwick</title>
        <MessagePage
          title="Something went wrong"
          actions={
            <>
              <Button size="lg" onClick={() => retry()}>
                Try again
              </Button>
              <Button asChild size="lg" variant="secondary">
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/">Go to the homepage</a>
              </Button>
            </>
          }
        >
          <p role="alert">
            The site didn’t load. It’s a problem on our side, and trying again
            often helps.
          </p>
        </MessagePage>
      </body>
    </html>
  );
}
