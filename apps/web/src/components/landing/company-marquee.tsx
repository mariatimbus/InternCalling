"use client";
import { useState } from "react";
import Link from "next/link";
import { CompanyAvatar } from "@/components/jobs/company-avatar";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { MarqueeCompany } from "@/lib/landing-companies";
import { usePrefersReducedMotion } from "./use-reduced-motion";

function CompanyList({ companies, hidden = false }: { companies: MarqueeCompany[]; hidden?: boolean }) {
  // pr-14 matches the gap so both copies are the same width and the -50% loop has no seam.
  return <ul aria-hidden={hidden || undefined} className="flex shrink-0 items-center gap-14 pr-14">
    {companies.map(({ name, initials, logoUrl, href }) => <li key={name} className="text-[1.1875rem] font-semibold whitespace-nowrap text-muted">
      {/* A company with a page links to it; the hidden copy's links stay out of the tab order. */}
      {href
        ? <Link href={href} prefetch={false} tabIndex={hidden ? -1 : undefined} className="flex min-h-11 items-center gap-2.5 rounded-control hover:text-accent">
          <CompanyAvatar companyName={name} initials={initials} logoUrl={logoUrl} size="xs" />{name}
        </Link>
        : <span className="flex min-h-11 items-center gap-2.5"><CompanyAvatar companyName={name} initials={initials} logoUrl={logoUrl} size="xs" />{name}</span>}
    </li>)}
  </ul>;
}

/**
 * Full-width band of companies from the newest catalog page, scrolling sideways. The list is rendered
 * twice for a continuous loop (the copy is hidden from assistive technology). Hover pauses it, and the
 * Pause band button stops it until resumed (WCAG 2.2.2). With reduced motion it never moves and the
 * button is not shown.
 */
export function CompanyMarquee({ companies }: { companies: MarqueeCompany[] }) {
  const reduced = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  if (companies.length === 0) return null;
  return <section aria-labelledby="companies-heading" className="full-bleed border-y border-line bg-elevated/60 py-6.5">
    {/* Same column as the page; the text stays centred and the button sits at the right of its row. */}
    <div className="mx-auto mb-4 flex w-full max-w-7xl flex-col items-center gap-1 px-6 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3 sm:px-10 lg:px-14">
      <h2 id="companies-heading" className="text-center text-[0.8125rem] font-normal text-muted sm:col-start-2">Internships this week from companies across Europe</h2>
      {!reduced && <div className="flex justify-end sm:col-start-3">
        {/* The visible label states the action, so no aria-pressed (same as the map and the demo). */}
        <Button variant="ghost" size="sm" onClick={() => setPaused((value) => !value)}>
          <Icon name={paused ? "play" : "pause"} className="size-4" />{paused ? "Play band" : "Pause band"}
        </Button>
      </div>}
    </div>
    <div className="group overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
      <div className={`flex w-max motion-safe:animate-marquee group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] ${paused ? "[animation-play-state:paused]" : ""}`}>
        <CompanyList companies={companies} />
        <CompanyList companies={companies} hidden />
      </div>
    </div>
  </section>;
}
