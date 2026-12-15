import { liftOnHover } from "@/components/jobs/public-opportunity-card";
import { Reveal } from "./reveal";

export const HOW_IT_WORKS_STEPS = [
  { title: "Upload your CV", text: "We read your studies, skills and experience into a profile you can review and edit." },
  { title: "See where you fit", text: "Every posting shows whether you are eligible and which requirements you already meet." },
  { title: "Apply and track", text: "Apply on the official employer site, then follow each application from saved to offer." },
] as const;

/** Three numbered steps on a tinted panel; the ordered list carries the numbering for assistive technology. The cards share the opportunity tiles' hover lift but are not interactive. */
export function HowItWorks() {
  return <section id="how-it-works" aria-labelledby="how-heading" className="mt-12 rounded-panel bg-nav-track p-6 sm:p-12">
    <h2 id="how-heading" className="text-[1.75rem] leading-tight font-bold tracking-[-0.03em] text-foreground">How InternCalling works</h2>
    <Reveal as="ol" className="mt-8 grid gap-5 md:grid-cols-3">
      {HOW_IT_WORKS_STEPS.map((step, index) => <li key={step.title} className={`rounded-card border border-line bg-card p-6 ${liftOnHover}`}>
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-on-primary">{index + 1}</span>
          <h3 className="card-title">{step.title}</h3>
        </div>
        <p className="mt-3 text-[0.9375rem] leading-[1.65] text-muted">{step.text}</p>
      </li>)}
    </Reveal>
  </section>;
}
