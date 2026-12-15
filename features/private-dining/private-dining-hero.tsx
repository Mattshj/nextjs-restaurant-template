import Image from "next/image";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { locationPhotos } from "@/features/home/photos";
import { bookingHref } from "@/lib/data/site";

const photo = locationPhotos["old-town"];

/** Top of the private dining page: what it is, the form's link and the room. */
export function PrivateDiningHero() {
  return (
    <section
      aria-labelledby="private-dining-title"
      className="page-container grid items-center gap-10 pt-8 pb-16 md:gap-12 md:pt-12 md:pb-22 lg:grid-cols-2"
    >
      <div className="flex flex-col items-start gap-6.5">
        <Badge>
          <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
          Private dining &amp; events
        </Badge>
        <h1
          id="private-dining-title"
          className="font-heading text-5xl leading-none font-extrabold tracking-display sm:text-6xl xl:text-7xl xl:leading-none"
        >
          Private dining,
          <br /> by the fire.
        </h1>
        <p className="max-w-124 text-lg leading-relaxed text-muted-foreground">
          A birthday, a work dinner, or everyone you like around one long table.
          Share your date, group size and budget, and we&rsquo;ll send a
          proposal with menus.
        </p>
        <div className="flex flex-wrap items-center gap-3.5">
          <Button asChild size="lg">
            <Link href="#enquiry">Start an enquiry</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href={bookingHref}>Book a table instead</Link>
          </Button>
        </div>
      </div>

      <figure className="relative h-80 overflow-hidden rounded-banner bg-accent sm:h-96 lg:h-140">
        {/* The page's largest image: fetched first rather than lazily. */}
        <Image
          src={photo.src}
          alt={photo.alt}
          fill
          sizes="(min-width: 1024px) 50vw, 100vw"
          placeholder="blur"
          loading="eager"
          fetchPriority="high"
          className="object-cover"
        />
        <figcaption className="absolute bottom-6 left-6 flex flex-col gap-1 rounded-xl bg-card px-5 py-4">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Old Town
          </span>
          <span className="font-semibold">The original room</span>
        </figcaption>
      </figure>
    </section>
  );
}
