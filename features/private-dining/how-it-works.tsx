import { SectionHeader } from "@/components/section-header";

/** Only what happens: staff reply by hand, and nothing is held meanwhile. */
const steps = [
  {
    title: "Tell us the plan",
    text: "When, how many of you and roughly what you’d like to spend. Best guesses are fine.",
  },
  {
    title: "We write back",
    text: "Someone from the restaurant reads every enquiry and replies by email, with a proposal and menus.",
  },
  {
    title: "Settle the details",
    text: "Change what you like until it’s right. Nothing is reserved until you’ve agreed it with us.",
  },
] as const;

/** "How it works": the three steps from enquiry to event. */
export function HowItWorks() {
  return (
    <section
      aria-labelledby="how-it-works-title"
      className="page-container flex flex-col gap-7 pb-16 md:pb-22"
    >
      <SectionHeader id="how-it-works-title" title="How it works" />
      <ol className="grid gap-5 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className="flex flex-col gap-3 rounded-card bg-card p-6 md:p-8"
          >
            <span
              aria-hidden="true"
              className="mb-2 flex size-11 items-center justify-center rounded-full bg-primary font-heading text-lg font-extrabold text-primary-foreground"
            >
              {index + 1}
            </span>
            <h3 className="font-heading text-2xl font-bold tracking-heading">
              {step.title}
            </h3>
            <p className="leading-relaxed text-muted-foreground">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
