"use client";
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "./use-reduced-motion";

export const COUNT_UP_MS = 1400;
const format = new Intl.NumberFormat("en-GB");

/** Ease-out cubic progress for a count that started `elapsed` milliseconds ago. */
export function countUpProgress(elapsed: number) {
  const t = Math.min(1, Math.max(0, elapsed / COUNT_UP_MS));
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Hero statistics. The server renders the final values; with motion allowed they count up from zero
 * once. Screen readers always get the final value, never the intermediate frames.
 */
export function HeroStats({ stats, className = "" }: { stats: { label: string; value: number }[]; className?: string }) {
  const reduced = usePrefersReducedMotion();
  const [progress, setProgress] = useState(1);
  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const next = countUpProgress(now - start);
      setProgress(next);
      if (next < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const value = "mt-1 text-[2rem] font-bold leading-tight tracking-[-0.03em] text-foreground";
  return <dl className={`flex flex-wrap gap-10 ${className}`}>
    {stats.map(({ label, value: total }) => <div key={label}>
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className={`${value} tabular-nums`}>
        <span aria-hidden="true">{format.format(reduced ? total : Math.round(total * progress))}</span>
        <span className="sr-only">{format.format(total)}</span>
      </dd>
    </div>)}
    <div>
      <dt className="text-[0.8125rem] text-muted">Catalogue refresh</dt>
      <dd className={value}>Daily</dd>
    </div>
  </dl>;
}
