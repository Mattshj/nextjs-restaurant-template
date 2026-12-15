import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { siteName } from "@/lib/data/site";
import { openGraphDefaults } from "@/lib/seo";
import type { NavLink } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Title, description, canonical URL and social card for one page. */
export function infoMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: `/${string}`;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      ...openGraphDefaults,
      title: `${title} · ${siteName}`,
      description,
      url: path,
    },
  };
}

/**
 * Layout shared by the information pages: a large heading and introduction,
 * optionally beside a visual, then the page's sections.
 */
export function InfoPage({
  title,
  intro,
  actions,
  visual,
  children,
}: {
  title: string;
  intro: ReactNode;
  actions?: ReactNode;
  visual?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main id="main-content" className="flex-1">
      <div className="page-container flex flex-col gap-14 pt-8 pb-16 md:gap-20 md:pt-12 md:pb-22">
        <header
          className={cn(
            "grid items-center gap-10 lg:gap-12",
            visual && "lg:grid-cols-2",
          )}
        >
          <div className="flex flex-col items-start gap-6">
            <h1 className="font-heading text-display font-extrabold tracking-display">
              {title}
            </h1>
            <div className="flex max-w-124 flex-col gap-4 text-lg leading-relaxed text-muted-foreground">
              {intro}
            </div>
            {actions && (
              <div className="flex flex-wrap items-center gap-3.5">
                {actions}
              </div>
            )}
          </div>
          {visual}
        </header>
        {children}
      </div>
    </main>
  );
}

/** A titled section: heading on the left, content on the right when wide. */
export function InfoSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-6 border-t border-border pt-8 lg:grid-cols-[22rem_1fr] lg:gap-12"
    >
      <h2
        id={id}
        className="font-heading text-3xl font-extrabold tracking-heading"
      >
        {title}
      </h2>
      <div className="flex max-w-2xl flex-col gap-4 leading-relaxed">
        {children}
      </div>
    </section>
  );
}

/** Row of cards, each leading to another page. */
export function LinkCards({
  cards,
}: {
  cards: readonly { title: string; text: string; link: NavLink }[];
}) {
  return (
    <ul className="grid gap-5 md:grid-cols-3">
      {cards.map(({ title, text, link }) => (
        <li
          key={title}
          className="flex flex-col gap-2 rounded-card bg-card p-6 text-card-foreground"
        >
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className="pb-2 text-muted-foreground">{text}</p>
          <Link
            href={link.href}
            className="mt-auto w-fit font-semibold underline underline-offset-4"
          >
            {link.label} <span aria-hidden="true">→</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
