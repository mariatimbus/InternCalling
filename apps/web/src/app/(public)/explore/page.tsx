import Link from "next/link";
import { getPublicCatalog, getPublicCounts } from "@/lib/api/catalog";
import { activeFilters, catalogSummary, countryOptions, popularCountryPills, readExploreFilters, remotePill, sheetFilterCount, typePills,
  type ExploreFilters, type ExploreQuery, type FilterPill } from "@/lib/explore-filters";
import { ExploreResults } from "@/components/jobs/explore-results";
import { ExploreFilterSheet } from "@/components/explore/explore-filter-sheet";
import { ErrorState } from "@/components/ui/error-state";
import { fieldControl } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { loadExplorePage } from "./load-more-action";

export const dynamic = "force-dynamic";
export const metadata = { title: "Explore opportunities | InternCalling" };

const pillBase = "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium motion-safe:transition-colors motion-safe:duration-200";
const pillIdle = "border-border bg-surface text-foreground hover:border-primary";
const pillCurrent = "border-primary bg-primary text-on-primary hover:bg-primary-hover";

/** A filter pill is a plain link (works without JavaScript); the selected one carries aria-current and clears its filter. */
function Pill({ pill }: { pill: FilterPill }) {
  return <Link href={pill.href} prefetch={false} aria-current={pill.current ? "true" : undefined} className={`${pillBase} ${pill.current ? pillCurrent : pillIdle}`}>
    {pill.label}
    {pill.n !== null && <span className={`tabular-nums text-xs ${pill.current ? "text-on-primary" : "text-muted"}`}>{pill.n}</span>}
  </Link>;
}

/** The other filters ride along when one form submits only part of them. */
function HiddenFilters({ filters, keep }: { filters: ExploreFilters; keep: ("search" | "type" | "country" | "remote")[] }) {
  return <>
    {keep.includes("search") && filters.search && <input type="hidden" name="q" value={filters.search} />}
    {keep.includes("type") && filters.type && <input type="hidden" name="type" value={filters.type} />}
    {keep.includes("country") && filters.country && <input type="hidden" name="country" value={filters.country} />}
    {keep.includes("remote") && filters.remote && <input type="hidden" name="remote" value="1" />}
  </>;
}

function SearchInput({ id, defaultValue }: { id: string; defaultValue: string }) {
  return <div className="relative min-w-0 flex-1">
    <label htmlFor={id} className="sr-only">Search opportunities</label>
    <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
    <input id={id} name="q" type="search" placeholder="Role, company or skill" maxLength={200} defaultValue={defaultValue} className={`${fieldControl} ps-9`} />
  </div>;
}

export default async function ExplorePage({ searchParams }: { searchParams: Promise<ExploreQuery> }) {
  const { page, ...filters } = readExploreFilters(await searchParams);
  const [result, counts] = await Promise.all([getPublicCatalog({ ...filters, page }).catch(() => null), getPublicCounts().catch(() => null)]);
  const summary = catalogSummary(counts);
  const types = typePills(filters, counts);
  const remote = remotePill(filters, counts);
  const popular = popularCountryPills(filters, counts);
  const countries = countryOptions(filters, counts);
  const active = activeFilters(filters);

  return <>
    <div className="flex flex-wrap items-end justify-between gap-5 pt-7 pb-6 sm:pt-10">
      <div className="max-w-2xl">
        <h1 className="page-title">Explore opportunities</h1>
        <p className="reading-text mt-3">{summary
          ? `${summary.total} open ${summary.total === 1 ? "role" : "roles"} in ${summary.countries} ${summary.countries === 1 ? "country" : "countries"}, straight from employers' own job boards. New postings every morning.`
          : "Internships, research and early career roles, straight from employers' own job boards. New postings every morning."}</p>
      </div>
      <Link href="/jobs" className={`group flex items-center gap-3 rounded-card border border-line bg-card px-4 py-3 hover:border-primary motion-safe:transition-colors motion-safe:duration-200`}>
        <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-accent"><Icon name="target" className="size-5" /></span>
        <span><span className="block text-sm font-semibold text-foreground">See your match score</span><span className="block text-xs text-muted">Sign in and upload your CV</span></span>
        <Icon name="arrow" className="size-4 text-accent motion-safe:transition-[translate] motion-safe:group-hover:translate-x-0.5" />
      </Link>
    </div>

    {/* Search and filters stay at the top while the results scroll (desktop). */}
    <section aria-label="Search and filters" className="z-10 border-y border-line bg-background py-4 lg:sticky lg:top-0">
      <div className="hidden flex-col gap-4 lg:flex">
        <form action="/explore" className="flex items-center gap-3">
          <SearchInput id="explore-search" defaultValue={filters.search} />
          <label htmlFor="explore-country" className="sr-only">Country</label>
          <select id="explore-country" name="country" defaultValue={filters.country} className={`${fieldControl} w-56`}>
            <option value="">All countries</option>
            {countries.map(({ code, name, total }) => <option key={code} value={code}>{name} ({total})</option>)}
          </select>
          <HiddenFilters filters={filters} keep={["type", "remote"]} />
          <button type="submit" className="inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover">Search</button>
        </form>
        <nav aria-label="Opportunity type" className="flex flex-wrap items-center gap-2">
          {types.map((pill) => <Pill key={pill.key} pill={pill} />)}
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-line" />
          <Pill pill={remote} />
        </nav>
        {popular.length > 0 && <nav aria-label="Popular countries" className="flex flex-wrap items-center gap-2">
          <span className="me-1 text-xs font-medium text-muted">Popular countries</span>
          {popular.map((pill) => <Pill key={pill.key} pill={pill} />)}
        </nav>}
      </div>

      {/* Mobile: search, the Filters sheet (country, remote) and a horizontal row of type pills. */}
      <div className="flex flex-col gap-3 lg:hidden">
        <div className="flex items-center gap-2">
          <form action="/explore" role="search" className="flex min-w-0 flex-1">
            <SearchInput id="explore-search-mobile" defaultValue={filters.search} />
            <HiddenFilters filters={filters} keep={["type", "country", "remote"]} />
          </form>
          <ExploreFilterSheet filters={filters} countries={countries} activeCount={sheetFilterCount(filters)} />
        </div>
        <noscript>
          <form action="/explore" className="flex flex-wrap items-center gap-3">
            <HiddenFilters filters={filters} keep={["search", "type"]} />
            <label htmlFor="explore-country-noscript" className="sr-only">Country</label>
            <select id="explore-country-noscript" name="country" defaultValue={filters.country} className={`${fieldControl} flex-1`}>
              <option value="">All countries</option>
              {countries.map(({ code, name, total }) => <option key={code} value={code}>{name} ({total})</option>)}
            </select>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="remote" value="1" defaultChecked={filters.remote} className="size-4 accent-primary" />Remote only</label>
            <button type="submit" className="inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-sm font-semibold text-on-primary">Show results</button>
          </form>
        </noscript>
        <nav aria-label="Opportunity type" className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 sm:-mx-10 sm:px-10">
          {types.map((pill) => <Pill key={pill.key} pill={pill} />)}
        </nav>
      </div>
    </section>

    {result ? <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-5">
        <h2 aria-live="polite" className="text-base font-semibold text-foreground">{result.total} {result.total === 1 ? "opportunity" : "opportunities"}</h2>
        {active.length > 0 && <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
          {active.map((filter) => <li key={filter.key}>
            <Link href={filter.href} prefetch={false} aria-label={`Remove filter ${filter.label}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-surface ps-3 pe-2 text-xs font-medium text-foreground hover:border-primary">
              {filter.label}<Icon name="x" className="size-3.5 text-muted" />
            </Link>
          </li>)}
          <li><Link href="/explore" prefetch={false} className="inline-flex min-h-9 items-center rounded-control px-1 text-xs font-medium text-accent underline underline-offset-4">Clear all</Link></li>
        </ul>}
        {/* The public catalog is always newest first; there is no other order to choose. */}
        <p className="ms-auto text-sm text-muted">Newest first</p>
      </div>
      {result.items.length
        ? <ExploreResults key={JSON.stringify([filters.search, filters.type, filters.country, filters.remote, page])} initial={result} loadMore={loadExplorePage.bind(null, filters)} />
        : <div className="rounded-card border border-dashed border-border bg-surface p-8 text-center">
          {active.length
            ? <><h2 className="section-title">No opportunities match these filters</h2>
              <p className="reading-text mx-auto mt-2 max-w-md">Try another country, or remove a filter.</p>
              <Link href="/explore" className="mt-5 inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover">Clear all filters</Link></>
            : <><h2 className="section-title">No opportunities available yet</h2>
              <p className="reading-text mx-auto mt-2 max-w-md">New postings arrive every morning. Check back soon.</p></>}
        </div>}
    </> : <div className="py-6"><ErrorState title="Opportunities could not be loaded" description="Check your connection and try again shortly." action={<Link href="/explore" className="text-accent underline">Try again</Link>} /></div>}

    <p className="mt-8 mb-12 max-w-3xl text-xs leading-relaxed text-muted">Applications take place on the official source website. Availability and requirements can change; check the original posting before applying.</p>
  </>;
}
