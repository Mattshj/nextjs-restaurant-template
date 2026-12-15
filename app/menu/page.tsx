import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { dishPhotos } from "@/features/home/photos";
import { MenuBrowser } from "@/features/menu/menu-browser";
import { featuredDishIds } from "@/lib/data/dishes";
import { bookingHref, siteName } from "@/lib/data/site";
import { buildMenuJsonLd, openGraphDefaults, serializeJsonLd } from "@/lib/seo";

const title = "Menu";
const description =
  "The whole Hearthwick menu, with diets and allergens for every dish. Filter it to see what suits you.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/menu" },
  openGraph: {
    ...openGraphDefaults,
    title: `${title} · ${siteName}`,
    description,
    url: "/menu",
  },
};

/** The full menu, with diet and allergen filters kept in the URL. */
export default function MenuPage() {
  return (
    <main id="main-content" className="flex-1">
      <script
        type="application/ld+json"
        // Static data we build ourselves; serializeJsonLd escapes `<` so it
        // can't break out of the script tag.
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildMenuJsonLd()) }}
      />
      <div className="page-container flex flex-col gap-10 pt-8 pb-16 md:gap-14 md:pt-12 md:pb-22">
        <header className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
          <div className="flex flex-col items-start gap-5">
            <h1 className="font-heading text-display font-extrabold tracking-display">
              The menu
            </h1>
            <p className="max-w-124 text-lg leading-relaxed text-muted-foreground">
              Seasonal plates from the fire, the same in all three rooms. Every
              dish lists its allergens, so you can filter out what doesn’t suit
              you.
            </p>
            <div className="flex flex-wrap items-center gap-3.5">
              <Button asChild size="lg">
                <Link href={bookingHref}>Book a table</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/order">Order pickup</Link>
              </Button>
            </div>
          </div>
          <ul
            aria-hidden="true"
            className="grid h-48 grid-cols-3 gap-3 md:h-80 md:gap-4"
          >
            {featuredDishIds.map((id) => (
              <li
                key={id}
                className="relative overflow-hidden rounded-card bg-accent md:rounded-banner"
              >
                <Image
                  src={dishPhotos[id].src}
                  alt=""
                  fill
                  // Wide photos cropped tall: sized by height, not width.
                  sizes="(min-width: 768px) 480px, 290px"
                  placeholder="blur"
                  className="object-cover"
                />
              </li>
            ))}
          </ul>
        </header>

        <MenuBrowser />

        <aside
          aria-labelledby="allergy-title"
          className="flex flex-col gap-3 rounded-banner bg-accent p-6 md:p-10"
        >
          <h2
            id="allergy-title"
            className="font-heading text-3xl font-bold tracking-tight"
          >
            If you have an allergy
          </h2>
          <p className="max-w-3xl leading-relaxed">
            Everything is cooked in one kitchen, over one fire, so no dish can
            be promised free of traces. Tell us about an allergy under “Special
            requests” when you book, and again when you order.
          </p>
          <p className="max-w-3xl text-sm">
            Hearthwick is a concept project: these dishes are a sample menu, and
            prices will be added later.
          </p>
        </aside>
      </div>
    </main>
  );
}
