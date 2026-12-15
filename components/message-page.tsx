import type { ReactNode } from "react";

/**
 * A page that only says one thing, e.g. "not found": a large heading, a
 * sentence or two, and the ways on from here.
 */
export function MessagePage({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <main id="main-content" className="flex flex-1 flex-col">
      <div className="page-container flex flex-1 flex-col items-start justify-center gap-6 py-20 md:py-28">
        <span aria-hidden="true" className="size-6 rounded-sm bg-primary" />
        <h1 className="max-w-4xl font-heading text-display font-extrabold tracking-display">
          {title}
        </h1>
        <div className="max-w-124 text-lg leading-relaxed text-muted-foreground">
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-3.5">{actions}</div>
      </div>
    </main>
  );
}
