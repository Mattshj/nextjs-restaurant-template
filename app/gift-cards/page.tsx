import Link from "next/link";

import { Button } from "@/components/ui/button";
import { InfoPage, infoMetadata, LinkCards } from "@/features/info/info-page";
import { bookingHref, siteName } from "@/lib/data/site";
import { PRIVATE_DINING_PATH } from "@/lib/enquiries/rules";

export const metadata = infoMetadata({
  title: "Gift cards",
  description:
    "Hearthwick gift cards aren’t on sale yet. Here’s how to treat someone to dinner in the meantime.",
  path: "/gift-cards",
});

/** Gift cards: not sold yet, with what a guest can do instead. */
export default function GiftCardsPage() {
  return (
    <InfoPage
      title="Give them dinner"
      intro={
        <>
          <p>
            Gift cards aren’t on sale yet: Hearthwick can’t take payments
            online, so there’s nothing to buy here for now.
          </p>
          <p>You can still set a table for someone. It only takes a minute.</p>
        </>
      }
      actions={
        <Button asChild size="lg">
          <Link href={bookingHref}>Book a table</Link>
        </Button>
      }
      visual={<GiftCard />}
    >
      <section aria-labelledby="meantime-title" className="flex flex-col gap-7">
        <h2
          id="meantime-title"
          className="font-heading text-section font-extrabold tracking-heading"
        >
          In the meantime
        </h2>
        <LinkCards
          cards={[
            {
              title: "Book it for them",
              text: "Make the booking in their name, with your email. You can change or cancel it until it starts.",
              link: { label: "Find a table", href: bookingHref },
            },
            {
              title: "Make it a party",
              text: "For a birthday or a larger group, tell us the date, the group size and your budget.",
              link: { label: "Private dining", href: PRIVATE_DINING_PATH },
            },
            {
              title: "Pick their favourites",
              text: "Every dish lists its labels and allergens, so you can check there’s plenty they’ll love.",
              link: { label: "See the menu", href: "/menu" },
            },
          ]}
        />
      </section>
    </InfoPage>
  );
}

/** Drawing of a gift card; decorative, as none exist yet. */
function GiftCard() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto w-full max-w-lg py-8 select-none"
    >
      <div className="absolute inset-x-6 top-4 bottom-12 rotate-6 rounded-card bg-primary" />
      <div className="relative flex aspect-8/5 -rotate-3 flex-col justify-between rounded-card surface-dark p-6 md:p-9">
        <p className="flex items-center gap-2.5 font-heading text-lg font-extrabold tracking-wider uppercase">
          <span className="size-3 rounded-xs bg-primary" />
          {siteName}
        </p>
        <p className="font-heading text-3xl leading-none font-extrabold tracking-display md:text-5xl">
          Dinner’s
          <br /> on the fire.
        </p>
      </div>
    </div>
  );
}
