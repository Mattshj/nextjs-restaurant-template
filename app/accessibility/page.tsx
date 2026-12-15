import Link from "next/link";

import { InfoPage, InfoSection, infoMetadata } from "@/features/info/info-page";
import { bookingHref } from "@/lib/data/site";

export const metadata = infoMetadata({
  title: "Accessibility",
  description:
    "How the Hearthwick site is built to work for everyone, what hasn’t been checked yet, and how to tell us what you need when you visit.",
  path: "/accessibility",
});

const features = [
  "Pages are built to work with a keyboard, with a clear outline around whatever is selected. A “Skip to content” link is the first stop on every page.",
  "Text and controls keep enough contrast with what’s behind them.",
  "Every form field has a label, and errors say what to fix.",
  "Pages fit a small phone without sideways scrolling.",
  "Animations switch off if your device asks for reduced motion.",
];

/** Accessibility statement: what's done, what isn't, and visiting. */
export default function AccessibilityPage() {
  return (
    <InfoPage
      title="Room for everyone"
      intro={
        <p>
          Booking dinner should be easy however you use the web. This page says
          what we’ve done about that, and what we haven’t checked yet.
        </p>
      }
    >
      <div className="flex flex-col gap-12">
        <InfoSection id="site-title" title="This site">
          <p>
            We build to the Web Content Accessibility Guidelines (WCAG), level
            AA.
          </p>
          <ul className="flex list-disc flex-col gap-2.5 pl-5 marker:text-muted-foreground">
            {features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </InfoSection>

        <InfoSection id="limits-title" title="What we haven’t checked">
          <p>
            Our automated tests find controls by their names and roles, as
            assistive technology does, and run at phone, tablet and desktop
            sizes. That catches a lot, but not everything.
          </p>
          <p>
            The site hasn’t had an independent audit, and people who use screen
            readers every day haven’t tested it. Some pages, such as booking a
            table or signing in, need JavaScript.
          </p>
        </InfoSection>

        <InfoSection id="visit-title" title="When you visit">
          <p>
            Tell us what you need under “Special requests” when you{" "}
            <Link
              href={bookingHref}
              className="font-semibold underline underline-offset-4"
            >
              book a table
            </Link>
            : a step-free route, space for a wheelchair or an assistance dog, a
            quieter corner. The hosts see it next to your booking.
          </p>
          <p>
            Hearthwick is a concept project, so there are no access details for
            each restaurant to list here.
          </p>
        </InfoSection>
      </div>
    </InfoPage>
  );
}
