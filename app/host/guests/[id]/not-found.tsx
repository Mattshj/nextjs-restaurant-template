import Link from "next/link";

import { GUEST_DIRECTORY_PATH } from "@/lib/crm/rules";

/** Shown inside the profile page when no guest has the id in the URL. */
export default function GuestNotFound() {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-5 py-12 md:py-16">
        <h1 className="font-heading text-4xl font-extrabold tracking-display md:text-5xl">
          No such guest
        </h1>
        <p className="text-lg text-muted-foreground">
          This link doesn’t match a guest. Search for them instead.
        </p>
        <Link
          href={GUEST_DIRECTORY_PATH}
          className="w-fit font-semibold underline underline-offset-4"
        >
          All guests <span aria-hidden="true">→</span>
        </Link>
      </div>
    </main>
  );
}
