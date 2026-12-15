import Image from "next/image";
import type { ReactNode } from "react";

import { locationPhotos } from "@/features/home/photos";
import type { LocationId } from "@/lib/types";

/**
 * A short page (signing in, resetting a password) beside a photo of one of
 * the rooms. The photo is decorative and only appears, and only loads,
 * where there's space for it. These pages are all forms that wait for
 * hydration (see `SubmitButton`), so each says when it needs JavaScript.
 */
export function PhotoLayout({
  room,
  children,
}: {
  room: LocationId;
  children: ReactNode;
}) {
  return (
    <div className="page-container grid gap-12 py-12 md:py-16 lg:grid-cols-2">
      <div className="flex flex-col gap-8 md:gap-10">
        {children}
        <noscript>
          <p className="text-sm text-muted-foreground">
            This page needs JavaScript. Please turn it on and reload the page.
          </p>
        </noscript>
      </div>
      <div className="relative hidden min-h-140 overflow-hidden rounded-banner bg-accent lg:block">
        <Image
          src={locationPhotos[room].src}
          alt=""
          fill
          sizes="(min-width: 1024px) 50vw, 1px"
          placeholder="blur"
          className="object-cover"
        />
      </div>
    </div>
  );
}
