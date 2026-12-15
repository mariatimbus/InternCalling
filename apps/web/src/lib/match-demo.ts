/** Sample match previews for the landing page. Fictional examples, always labelled "Example". */
export type DemoRequirement = { label: string; met: boolean; points: number };
export type DemoExample = {
  initials: string; title: string; meta: string; eligible: boolean;
  /** Shown after "Not eligible · " when eligible is false. */
  ineligibleReason?: string;
  requirements: DemoRequirement[];
};

export const DEMO_EXAMPLES: readonly DemoExample[] = [
  { initials: "SE", title: "Software Engineering Intern", meta: "Example company · Berlin · Hybrid", eligible: true, requirements: [
    { label: "Python", met: true, points: 30 }, { label: "SQL", met: true, points: 20 },
    { label: "Bachelor's or Master's student", met: true, points: 25 }, { label: "German, B2 or higher", met: false, points: 25 },
  ] },
  { initials: "DA", title: "Data Analyst Intern", meta: "Example company · Amsterdam · On-site", eligible: true, requirements: [
    { label: "Python", met: true, points: 25 }, { label: "Statistics coursework", met: true, points: 25 },
    { label: "Power BI", met: false, points: 20 }, { label: "Graduating 2027 or later", met: true, points: 30 },
  ] },
  { initials: "ML", title: "Machine Learning Intern", meta: "Example company · Paris · Hybrid", eligible: false, ineligibleReason: "requires a Master's student", requirements: [
    { label: "PyTorch", met: true, points: 30 }, { label: "Python", met: true, points: 20 },
    { label: "Master's student", met: false, points: 30 }, { label: "English, C1", met: true, points: 20 },
  ] },
];

/**
 * Demo cycle: step 0 shows an empty check, steps 1-4 reveal one requirement each, step 5 holds the
 * finished result, then the next example starts again at step 0.
 */
export type DemoState = { example: number; step: number; delay: number };
export const DEMO_FINAL_STEP = 5;
export const DEMO_START: DemoState = { example: 0, step: 0, delay: 900 };

/** The state after `state.delay` milliseconds, with the delay before the following change. */
export function nextDemo({ example, step }: DemoState, examples: readonly DemoExample[] = DEMO_EXAMPLES): DemoState {
  if (step < DEMO_FINAL_STEP) return { example, step: step + 1, delay: step + 1 === DEMO_FINAL_STEP ? 2600 : 700 };
  return { example: (example + 1) % examples.length, step: 0, delay: 500 };
}

export type DemoFrame = {
  example: DemoExample;
  requirements: (DemoRequirement & { visible: boolean; earned: number; pointsLabel: string })[];
  earned: number; total: number; metCount: number; score: number; done: boolean;
  verdict: string; summary: string;
};

/** What the card shows for an example at a step: revealed requirements, running score and verdict. */
export function demoFrame(exampleIndex: number, step: number, examples: readonly DemoExample[] = DEMO_EXAMPLES): DemoFrame {
  const example = examples[exampleIndex % examples.length];
  const count = example.requirements.length;
  const shown = Math.max(0, Math.min(step, count));
  let earned = 0, total = 0, metCount = 0;
  const requirements = example.requirements.map((requirement, index) => {
    const visible = index < shown;
    total += requirement.points;
    if (visible && requirement.met) { earned += requirement.points; metCount += 1; }
    const value = requirement.met ? requirement.points : 0;
    return { ...requirement, visible, earned: value, pointsLabel: `${value} / ${requirement.points} pts` };
  });
  const done = shown === count;
  return {
    example, requirements, earned, total, metCount, done,
    score: total ? Math.round(earned / total * 100) : 0,
    verdict: !done ? "Checking requirements…" : example.eligible ? "You're eligible" : `Not eligible · ${example.ineligibleReason ?? "requirements not met"}`,
    summary: done ? `${metCount} of ${count} requirements met · ${earned} / ${total} pts` : "Comparing this posting with the sample profile",
  };
}
