"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { chipTone } from "@/components/jobs/match-requirements";
import { DEMO_FINAL_STEP, DEMO_START, demoFrame, nextDemo } from "@/lib/match-demo";
import { usePrefersReducedMotion } from "./use-reduced-motion";

/**
 * Example match preview: requirements are checked one by one, the score ring fills, the verdict appears,
 * then the next example starts. No live region, so screen readers are not told about every step. The
 * Pause demo button stops it until resumed (WCAG 2.2.2). With reduced motion the first example is shown
 * complete and still, without the button.
 */
export function MatchDemo() {
  const reduced = usePrefersReducedMotion();
  const [state, setState] = useState(DEMO_START);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (reduced || paused) return;
    const timer = setTimeout(() => setState(nextDemo), state.delay);
    return () => clearTimeout(timer);
  }, [reduced, paused, state]);

  const frame = reduced ? demoFrame(0, DEMO_FINAL_STEP) : demoFrame(state.example, state.step);
  const { example } = frame;
  const muted = frame.done && !example.eligible;

  return <div className="min-w-0">
    <article aria-label="Example match preview" className="rounded-panel border border-line bg-surface p-6">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-[0.375rem] border border-dashed border-border px-2 py-0.5 text-xs font-semibold text-muted">Example</span>
        <span className="text-xs text-muted">Match preview for a sample profile</span>
      </div>
      <div className="mt-4.5 flex items-center gap-3.5">
        <div aria-hidden="true" className="flex size-13 flex-none items-center justify-center rounded-xl bg-mark-surface text-lg font-bold text-accent">{example.initials}</div>
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-foreground">{example.title}</h3>
          <p className="mt-0.5 text-[0.8125rem] text-muted">{example.meta}</p>
        </div>
      </div>
      <div className="mt-5 flex items-center gap-4.5 border-y border-line py-4">
        <div className="relative size-21 flex-none">
          <svg role="img" aria-label={`Match score ${frame.score} percent`} viewBox="0 0 84 84" className="size-full -rotate-90">
            <circle cx="42" cy="42" r="34" fill="none" stroke="currentColor" strokeWidth="8" className="text-accent/15" />
            <circle cx="42" cy="42" r="34" pathLength="100" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
              strokeDasharray={`${frame.score} 100`}
              className={`${muted ? "text-muted" : "text-primary"} motion-safe:transition-[stroke-dasharray,color] motion-safe:duration-600 motion-safe:ease-[cubic-bezier(0.2,0.7,0.2,1)]`} />
          </svg>
          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-xl font-bold text-foreground tabular-nums">{frame.score}%</span>
        </div>
        <div>
          <p className="text-[0.9375rem] font-semibold text-foreground">Match Score</p>
          <p className="mt-1 min-h-5 text-[0.8125rem] text-muted">{frame.verdict}</p>
        </div>
      </div>
      <ul className="mt-3.5 flex flex-col gap-2">
        {frame.requirements.map((requirement) => <li key={requirement.label}
          className={`flex items-center gap-3 rounded-control border px-3 py-2.5 motion-safe:transition-[opacity,translate] motion-safe:duration-350 ${chipTone[requirement.met ? "met" : "missing"]} ${requirement.visible ? "opacity-100" : "translate-x-2 opacity-15"}`}>
          <Icon name={requirement.met ? "check" : "x"} className="size-4" />
          <span className="sr-only">{requirement.met ? "Met: " : "Not met: "}</span>
          <span className="flex-1 text-sm">{requirement.label}</span>
          <span className="text-xs font-semibold tabular-nums opacity-80">{requirement.pointsLabel}</span>
        </li>)}
      </ul>
      <p className="mt-3.5 text-xs text-muted">{frame.summary}</p>
    </article>
    {!reduced && <div className="mt-2 flex justify-end">
      {/* The visible label states the action, so no aria-pressed (same as the map's tour button). */}
      <Button variant="ghost" size="sm" onClick={() => setPaused((value) => !value)}>
        <Icon name={paused ? "play" : "pause"} className="size-4" />{paused ? "Play demo" : "Pause demo"}
      </Button>
    </div>}
  </div>;
}
