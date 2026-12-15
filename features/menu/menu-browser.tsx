"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  allergenNames,
  menu,
  menuItemLabels,
  menuItems,
  type Allergen,
  type Diet,
  type MenuItem,
  type MenuSection,
} from "@/lib/data/menu";

import {
  allergens,
  filterMenu,
  menuHref,
  noFilter,
  parseMenuFilter,
  type MenuFilter,
} from "./menu-filter";

/**
 * The whole menu with its filters. The filter lives in the URL, so a
 * filtered menu can be shared and survives a reload.
 *
 * The full menu is prerendered; only {@link FilterFromUrl} waits for the
 * URL, so the filters are never swapped out as the page hydrates.
 */
export function MenuBrowser() {
  const [filter, setFilter] = useState<MenuFilter>(noFilter);
  const sections = filterMenu(menu, filter);
  const shown = sections.reduce((sum, { items }) => sum + items.length, 0);
  const filtered = filter.diet !== null || filter.without.length > 0;

  function changeFilter(next: MenuFilter) {
    setFilter(next);
    // Next.js syncs native history updates with useSearchParams, so this
    // re-renders without a server round trip.
    window.history.replaceState(null, "", menuHref(next));
  }

  return (
    <div className="flex flex-col gap-12 md:gap-16">
      <Suspense fallback={null}>
        <FilterFromUrl onFilter={setFilter} />
      </Suspense>

      <section
        aria-label="Filter the menu"
        className="flex flex-col gap-6 rounded-banner surface-dark p-6 md:p-8"
      >
        <div className="grid gap-6 lg:grid-cols-[auto_1fr] lg:gap-12">
          <FilterGroup id="menu-diet" label="Show">
            <ToggleGroup
              type="single"
              variant="dark"
              aria-labelledby="menu-diet"
              value={filter.diet ?? "all"}
              onValueChange={(value) => {
                // Pressing the chosen one again would clear it: keep it.
                if (!value) return;
                changeFilter({
                  ...filter,
                  diet: value === "all" ? null : (value as Diet),
                });
              }}
            >
              <ToggleGroupItem value="all">Everything</ToggleGroupItem>
              <ToggleGroupItem value="vegetarian">Vegetarian</ToggleGroupItem>
              <ToggleGroupItem value="vegan">Vegan</ToggleGroupItem>
            </ToggleGroup>
          </FilterGroup>
          <FilterGroup id="menu-without" label="Leave out dishes with">
            <ToggleGroup
              type="multiple"
              variant="dark"
              aria-labelledby="menu-without"
              value={[...filter.without]}
              onValueChange={(values) =>
                changeFilter({
                  ...filter,
                  without: allergens.filter((a) => values.includes(a)),
                })
              }
            >
              {allergens.map((allergen: Allergen) => (
                <ToggleGroupItem key={allergen} value={allergen}>
                  {allergenNames[allergen]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FilterGroup>
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-graphite-border pt-5 text-sm">
          <p role="status">
            {shown === menuItems.length
              ? `Showing all ${shown} dishes and drinks`
              : `Showing ${shown} of ${menuItems.length} dishes and drinks`}
          </p>
          {filtered && (
            <button
              type="button"
              onClick={() => changeFilter(noFilter)}
              className="font-semibold underline underline-offset-4"
            >
              Clear filters
            </button>
          )}
        </div>
      </section>

      {sections.map((section) => (
        <MenuSectionList key={section.id} section={section} />
      ))}
      {shown === 0 && (
        <div className="flex flex-col items-start gap-4">
          <h2 className="font-heading text-section font-extrabold tracking-heading">
            Nothing fits all of that
          </h2>
          <p className="text-lg text-muted-foreground">
            Try leaving out fewer allergens.
          </p>
          <Button onClick={() => changeFilter(noFilter)}>
            Show the whole menu
          </Button>
        </div>
      )}
    </div>
  );
}

function FilterGroup({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p id={id} className="text-sm font-semibold text-muted-on-graphite">
        {label}
      </p>
      {children}
    </div>
  );
}

/** One part of the menu: its name beside its dishes on wide screens. */
function MenuSectionList({ section }: { section: MenuSection }) {
  const titleId = `${section.id}-title`;
  return (
    <section
      id={section.id}
      aria-labelledby={titleId}
      className="grid scroll-mt-6 gap-6 lg:grid-cols-[18rem_1fr] lg:gap-12"
    >
      <div className="flex flex-col gap-2 lg:sticky lg:top-8 lg:self-start">
        <h2
          id={titleId}
          className="font-heading text-4xl font-extrabold tracking-heading"
        >
          {section.name}
        </h2>
        <p className="text-muted-foreground">{section.summary}</p>
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {section.items.map((item) => (
          <li key={item.id}>
            <MenuDish item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function MenuDish({ item }: { item: MenuItem }) {
  const contains = item.allergens.map((a) => allergenNames[a].toLowerCase());
  return (
    <article className="flex h-full flex-col gap-4 rounded-card bg-card p-6">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-lg font-semibold">{item.name}</h3>
          <p className="font-semibold">{item.price}</p>
        </div>
        <p className="text-muted-foreground">{item.description}</p>
      </div>
      <div className="mt-auto flex flex-col gap-3">
        <ul aria-label="Labels" className="flex flex-wrap gap-1.5 empty:hidden">
          {menuItemLabels(item).map((label) => (
            <li key={label}>
              <Badge variant="subtle" size="sm">
                {label}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {contains.length > 0
            ? `Contains ${contains.join(", ")}`
            : "None of the listed allergens"}
        </p>
      </div>
    </article>
  );
}

/**
 * Reports the URL's filter on hydration and whenever it changes, e.g.
 * going back. Renders nothing.
 */
function FilterFromUrl({
  onFilter,
}: {
  onFilter: (filter: MenuFilter) => void;
}) {
  const search = useSearchParams().toString();

  useEffect(() => {
    onFilter(parseMenuFilter(new URLSearchParams(search)));
  }, [search, onFilter]);

  return null;
}
