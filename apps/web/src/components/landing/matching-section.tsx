import { MatchDemo } from "./match-demo";

const points = [
  "Eligibility from your degree and study year",
  "Every score explained, requirement by requirement",
  "Works without any AI service; nothing is invented",
];

/** "See exactly where you stand": what matching shows, beside a labelled example preview. */
export function MatchingSection() {
  return <section aria-labelledby="matching-heading" className="grid items-center gap-16 pt-20 pb-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,28.75rem)]">
    <div className="min-w-0">
      <p className="display-accent text-[0.8125rem] font-semibold tracking-[0.12em] uppercase">Matching</p>
      <h2 id="matching-heading" className="mt-3 text-[clamp(1.75rem,1.2rem+1.6vw,2.5rem)] leading-[1.12] font-bold tracking-[-0.035em] text-foreground [text-wrap:balance]">
        See exactly where you stand, before you apply.
      </h2>
      <p className="reading-text mt-4.5 max-w-[32rem] sm:text-[1.0625rem]">
        Upload your CV once. Every posting then shows whether you are eligible, which requirements you already meet, and how many points each one is worth.
      </p>
      <ul className="mt-6.5 flex flex-col gap-3 text-[0.9375rem] text-foreground">
        {points.map((point) => <li key={point} className="flex items-center gap-2.5"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />{point}</li>)}
      </ul>
    </div>
    <MatchDemo />
  </section>;
}
