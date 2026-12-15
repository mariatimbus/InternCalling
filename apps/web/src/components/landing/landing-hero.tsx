import Link from "next/link";
import type { OpportunityCounts, OpportunityPage } from "@/lib/api/types";
import { Icon } from "@/components/ui/icon";
import { buildCountryPills, buildMapCountries, countryCount, latestPostingByCountry, type CountryPill } from "@/lib/landing-map";
import { Flag } from "@/components/ui/flag";
import { HeroMap } from "./hero-map";
import { HeroStats } from "./hero-stats";

/** Below 1024px the map gives way to pills for every country with postings, matching the Countries figure. */
function CountryPills({ countries, className = "" }: { countries: CountryPill[]; className?: string }) {
  return <div role="group" aria-label="Open opportunities by country" className={className}>
    <ul className="flex flex-wrap gap-2">
      {countries.map(({ code, name, n, href, label }) => <li key={code}>
        <Link href={href} prefetch={false} aria-label={label}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border/60 bg-surface px-4 text-sm font-medium text-foreground tabular-nums hover:border-primary hover:text-accent motion-safe:transition-colors">
          <Flag code={code} />{name} · {n}
        </Link>
      </li>)}
    </ul>
  </div>;
}

/**
 * Landing hero. Counts drive the map, the country pills and the Countries figure; the newest catalog
 * page supplies each country's latest posting. Either source may be missing (null) after an API
 * failure: the hero then renders without the parts that depend on it.
 */
export function LandingHero({ counts, latest, openTotal, viewer = null }: {
  counts: OpportunityCounts | null;
  latest: OpportunityPage | null;
  openTotal: number | null;
  /** A signed-in student: the second button leads to their matches (completed profile) or to onboarding instead of sign-up. */
  viewer?: "complete" | "incomplete" | null;
}) {
  const countries = counts ? buildMapCountries(counts.countries, latest ? latestPostingByCountry(latest.items) : {}) : [];
  const pills = counts ? buildCountryPills(counts.countries) : [];
  const countriesTotal = counts ? countryCount(counts.countries) : 0;
  const stats = [
    ...(openTotal !== null ? [{ label: "Open opportunities", value: openTotal }] : []),
    ...(countriesTotal > 0 ? [{ label: "Countries", value: countriesTotal }] : []),
  ];
  const rise = "motion-safe:animate-hero-rise";
  const second = viewer === "complete" ? { href: "/jobs", label: "See your matches" }
    : viewer === "incomplete" ? { href: "/onboarding", label: "Finish your profile" } : { href: "/sign-up", label: "Create a free account" };

  return <section aria-labelledby="hero-heading" className="grid items-center gap-10 pt-14 pb-12 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,40rem)]">
    <div className="min-w-0">
      <p className={`inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1.5 text-[0.8125rem] font-semibold text-accent ${rise}`}>
        <span aria-hidden="true" className="size-2 rounded-full bg-primary" />New postings every morning, all over Europe
      </p>
      <h1 id="hero-heading" className={`display-title mt-5.5 max-w-[14ch] ${rise} [animation-delay:80ms]`}>
        Find your first role in <span className="display-accent">European tech.</span>
      </h1>
      <p className={`reading-text mt-5.5 max-w-[33rem] sm:text-[1.1875rem] sm:leading-[1.6] ${rise} [animation-delay:160ms]`}>
        {countriesTotal > 0
          ? <>Open roles in {countriesTotal} {countriesTotal === 1 ? "country" : "countries"}, straight from employers&apos; own job boards. Pick a country{countries.length > 0 && <span className="hidden lg:inline"> on the map</span>}, then see where you are <strong>eligible</strong> and how well each role <strong>matches your CV</strong>.</>
          : <>Open roles straight from employers&apos; own job boards. See where you are <strong>eligible</strong> and how well each role <strong>matches your CV</strong>.</>}
      </p>
      <div className={`mt-8 flex flex-wrap gap-3 ${rise} [animation-delay:240ms]`}>
        <Link href="/explore" className="inline-flex min-h-12 items-center gap-2 rounded-control bg-primary px-6 text-[0.9375rem] font-semibold text-on-primary hover:bg-primary-hover hover:text-on-primary motion-safe:transition-colors">
          Explore by country<Icon name="arrow" className="size-4" />
        </Link>
        <Link href={second.href} className="inline-flex min-h-12 items-center rounded-control border border-border/60 bg-surface px-6 text-[0.9375rem] font-semibold text-foreground hover:border-primary hover:text-accent motion-safe:transition-colors">
          {second.label}
        </Link>
      </div>
      {stats.length > 0 && <HeroStats stats={stats} className={`mt-10 ${rise} [animation-delay:320ms]`} />}
      {/* Below 1024px: the map as a visualisation under the text, then the pills, which are the controls. */}
      {countries.length > 0 && <HeroMap countries={countries} compact className="mt-10 lg:hidden" />}
      {pills.length > 0 && <CountryPills countries={pills} className={`${countries.length > 0 ? "mt-6" : "mt-10"} lg:hidden`} />}
    </div>
    {countries.length > 0 && <HeroMap countries={countries} className="hidden lg:block" />}
  </section>;
}
