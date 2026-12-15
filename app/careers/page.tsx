import Image from "next/image";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { locationPhotos } from "@/features/home/photos";
import { InfoPage, InfoSection, infoMetadata } from "@/features/info/info-page";

export const metadata = infoMetadata({
  title: "Careers",
  description:
    "Hearthwick has no open roles: it’s a concept project. Here’s what it is and who made it.",
  path: "/careers",
});

const teams = [
  {
    name: "The hearth",
    text: "Cooks who tend the fire, and build a menu around what it does best.",
  },
  {
    name: "The room",
    text: "Hosts and servers who know who’s coming, and what matters to them.",
  },
  {
    name: "The pass",
    text: "The people between the two, who send every plate out right.",
  },
];

/** Careers: no roles, since the restaurant is fictional, and the page says so. */
export default function CareersPage() {
  const photo = locationPhotos.downtown;
  return (
    <InfoPage
      title="Work by the fire"
      intro={
        <>
          <p>
            There are no open roles. Hearthwick is a concept project, so please
            don’t send an application: there’s no kitchen to join.
          </p>
          <p>If there were one, this is how we’d want it to run.</p>
        </>
      }
      actions={
        <Button asChild size="lg" variant="secondary">
          <Link href="/menu">See what we’d cook</Link>
        </Button>
      }
      visual={
        <div className="relative h-72 overflow-hidden rounded-banner bg-accent md:h-120">
          <Image
            src={photo.src}
            alt={photo.alt}
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            placeholder="blur"
            className="object-cover"
          />
        </div>
      }
    >
      <section
        aria-labelledby="teams-title"
        className="flex flex-col gap-10 rounded-banner surface-dark p-6 py-10 md:p-12"
      >
        <h2
          id="teams-title"
          className="font-heading text-section font-extrabold tracking-heading"
        >
          Three teams, one service
        </h2>
        <ul className="grid gap-8 md:grid-cols-3">
          {teams.map(({ name, text }) => (
            <li
              key={name}
              className="flex flex-col gap-2 border-t border-graphite-border pt-5"
            >
              <h3 className="text-2xl font-semibold">{name}</h3>
              <p className="leading-relaxed text-muted-on-graphite">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <InfoSection id="project-title" title="What this really is">
        <p>
          Hearthwick is a portfolio piece by MapleCatch Solutions: a restaurant
          group made up to show a real booking system at work.
        </p>
        <p>
          The restaurant is fictional, but the software isn’t. Tables are held
          and booked in a database, guests manage their own bookings, and staff
          run the day from a dashboard.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
