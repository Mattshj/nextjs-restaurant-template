import type { Metadata } from "next";

import { EnquiryPanel } from "@/features/private-dining/enquiry-panel";
import { HowItWorks } from "@/features/private-dining/how-it-works";
import { PrivateDiningHero } from "@/features/private-dining/private-dining-hero";
import { siteName } from "@/lib/data/site";
import { openGraphDefaults } from "@/lib/seo";

const title = "Private dining & events";
const description =
  "Private dining for groups at Hearthwick. Share your date, group size and budget, and we’ll send a proposal with menus.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/private-dining" },
  openGraph: {
    ...openGraphDefaults,
    title: `${title} · ${siteName}`,
    description,
    url: "/private-dining",
  },
};

/** Private dining: the room, how it works, and the enquiry form. */
export default function PrivateDiningPage() {
  return (
    <main id="main-content" className="flex-1">
      <PrivateDiningHero />
      <HowItWorks />
      <EnquiryPanel />
    </main>
  );
}
