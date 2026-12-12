"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cardPlacement, COMPACT_NUMBER_MIN_SIZE, compactBubbleIsLink, compactBubbleSize, MAP_DESIGN_WIDTH, MAP_TOUR_INTERVAL_MS, tourCodes, type MapCountry } from "@/lib/landing-map";
import { usePrefersReducedMotion } from "./use-reduced-motion";

/** Arrow from the mockup's "See all" button (heavier stroke than the shared icon set). */
function Arrow() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

/**
 * Europe map with one bubble per country. Hover or focus makes a bubble active and opens its card;
 * otherwise a tour visits the largest countries every few seconds. The Pause tour button stops it until
 * the visitor resumes it (WCAG 2.2.2). With reduced motion nothing animates, the tour never starts and the
 * button is not shown. Links skip prefetching: up to 17 country links should not each hit the API.
 *
 * `compact` (below 1024px) is a visualisation at most 320px wide: bubbles scale with the map width, there is
 * no floating card, and a caption names the toured country. The country pills are the controls there, so a
 * bubble stays a link only if it is a 44×44px target; smaller ones are hidden from assistive technology.
 */
export function HeroMap({ countries, className = "", compact = false }: { countries: MapCountry[]; className?: string; compact?: boolean }) {
  const reduced = usePrefersReducedMotion();
  const tourKey = tourCodes(countries).join(",");
  const [active, setActive] = useState(() => tourKey.split(",")[0]);
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const touring = !reduced && tourKey.includes(",");

  useEffect(() => {
    const tour = tourKey.split(",").filter(Boolean);
    if (reduced || held || paused || tour.length < 2) return;
    const timer = setInterval(() => setActive((current) => tour[(tour.indexOf(current) + 1) % tour.length]), MAP_TOUR_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [reduced, held, paused, tourKey]);

  const current = countries.find(({ code }) => code === active) ?? countries[0];
  if (!current) return null;
  const hold = (code?: string) => { if (code) setActive(code); setHeld(true); };
  const release = () => setHeld(false);
  const placement = cardPlacement(current);
  const pause = touring && <div className="mt-2 flex justify-end">
    {/* The visible label states the action, so no aria-pressed: "Play tour, pressed" would contradict it. */}
    <Button variant="ghost" size="sm" onClick={() => setPaused((value) => !value)}>
      <Icon name={paused ? "play" : "pause"} className="size-4" />{paused ? "Play tour" : "Pause tour"}
    </Button>
  </div>;

  if (compact) {
    const interactive = countries.some(({ size }) => compactBubbleIsLink(size));
    // Sizes in container width units, relative to the design width, so bubbles keep their spacing at any map width.
    const scaled = (px: number) => `${(px / MAP_DESIGN_WIDTH) * 100}cqw`;
    return <div className={`min-w-0 ${className}`}>
      <div {...(interactive ? { role: "group", "aria-label": "Open opportunities by country" } : { "aria-hidden": true })}
        className="@container relative mx-auto aspect-[760/726] w-full max-w-80 overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 bg-[url(/maps/europe-dots.svg)] bg-contain bg-center bg-no-repeat opacity-85" />
        {countries.map((country, index) => {
          const on = country.code === current.code;
          const bubble = <>
            {on && <span aria-hidden="true" className="pointer-events-none absolute inset-0 hidden rounded-full bg-primary motion-safe:block motion-safe:animate-bubble-pulse" />}
            <span className={`relative flex size-full items-center justify-center rounded-full motion-safe:animate-bubble-pop motion-safe:transition-[scale,background-color] motion-safe:duration-250 ${on ? "scale-[1.12] bg-primary" : "bg-cobalt-blue"}`}
              style={{ animationDelay: `${0.3 + index * 0.05}s` }}>{compactBubbleSize(country.size) >= COMPACT_NUMBER_MIN_SIZE ? country.n : null}</span>
          </>;
          const style = { left: `${country.x}%`, top: `${country.y}%`, width: scaled(country.size), height: scaled(country.size), fontSize: `max(9px, ${scaled(country.fontSize)})`, zIndex: on ? 20 : 10 };
          const shape = "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold text-on-primary tabular-nums";
          return compactBubbleIsLink(country.size)
            ? <Link key={country.code} href={country.href} prefetch={false} aria-label={country.label}
              onMouseEnter={() => hold(country.code)} onFocus={() => hold(country.code)} onMouseLeave={release} onBlur={release}
              className={`${shape} no-underline outline-offset-[3px] hover:text-on-primary focus-visible:outline-3 focus-visible:outline-focus`} style={style}>{bubble}</Link>
            : <span key={country.code} aria-hidden="true" className={shape} style={style}>{bubble}</span>;
        })}
      </div>
      {/* Visual only: the pills below carry the same figures for assistive technology. */}
      <p aria-hidden="true" className="mt-2 text-center text-sm text-muted"><span className="font-semibold text-foreground">{current.name}</span> · {current.n} open</p>
      {pause}
    </div>;
  }

  return <div className={`min-w-0 ${className}`}>
  <div role="group" aria-label="Open opportunities by country" className="relative aspect-[760/726] w-full min-w-0">
    <div aria-hidden="true" className="absolute inset-0 bg-[url(/maps/europe-dots.svg)] bg-contain bg-center bg-no-repeat opacity-85" />
    {countries.map((country, index) => {
      const on = country.code === current.code;
      return <Link key={country.code} href={country.href} prefetch={false} aria-label={country.label}
        onMouseEnter={() => hold(country.code)} onFocus={() => hold(country.code)} onMouseLeave={release} onBlur={release}
        className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold text-on-primary tabular-nums no-underline outline-offset-[3px] hover:text-on-primary focus-visible:outline-3 focus-visible:outline-focus"
        style={{ left: `${country.x}%`, top: `${country.y}%`, width: country.size, height: country.size, fontSize: country.fontSize, zIndex: on ? 20 : 10 }}>
        {on && <span aria-hidden="true" className="pointer-events-none absolute inset-0 hidden rounded-full bg-primary motion-safe:block motion-safe:animate-bubble-pulse" />}
        <span className={`relative flex size-full items-center justify-center rounded-full motion-safe:animate-bubble-pop motion-safe:transition-[scale,background-color] motion-safe:duration-250 ${on ? "scale-[1.12] bg-primary shadow-[0_8px_22px_-8px_rgb(31_60_163/0.8)]" : "bg-cobalt-blue"}`}
          style={{ animationDelay: `${0.3 + index * 0.05}s` }}>{country.n}</span>
      </Link>;
    })}
    <div className="absolute z-30 w-68 motion-safe:transition-[left,top] motion-safe:duration-600 motion-safe:ease-[cubic-bezier(0.2,0.7,0.2,1)]" style={placement}
      aria-live={held ? "polite" : "off"} onMouseEnter={() => hold()} onMouseLeave={release} onFocus={() => hold()} onBlur={release}>
      <div className="rounded-card border border-line bg-surface p-4 shadow-[0_18px_36px_-22px_rgb(20_42_123/0.55)]">
        <p className="flex items-center justify-between gap-2">
          <span className="text-[1.0625rem] font-bold text-foreground">{current.name}</span>
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-accent">{current.n} open</span>
        </p>
        {current.latest && <>
          <p className="mt-2.5 text-xs text-muted">Latest posting</p>
          <p className="mt-0.5 text-sm leading-[1.3] font-semibold text-foreground [overflow-wrap:anywhere]">{current.latest.title}</p>
          {current.latest.where && <p className="mt-0.5 text-[0.8125rem] text-muted [overflow-wrap:anywhere]">{current.latest.where}</p>}
        </>}
        <Link href={current.href} prefetch={false}
          className="group mt-3.5 flex items-center justify-between gap-2.5 rounded-[0.625rem] bg-primary py-2.5 pr-2.5 pl-4 text-sm font-semibold text-on-primary no-underline hover:bg-primary-hover hover:text-on-primary motion-safe:transition-colors motion-safe:duration-200">
          See all {current.n} in {current.inName}
          <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-accent group-hover:translate-x-[3px] motion-safe:transition-[translate] motion-safe:duration-200"><Arrow /></span>
        </Link>
      </div>
    </div>
  </div>
  {pause}
  </div>;
}
