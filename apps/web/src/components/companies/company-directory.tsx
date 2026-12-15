import Link from "next/link";
import type { ReactNode } from "react";
import { Pill } from "@/components/explore/filter-controls";
import { SEARCH_BAR_HEIGHT, SearchBar, searchBarFormId } from "@/components/ui/search-bar";
import { Reveal } from "@/components/landing/reveal";
import { fieldControl } from "@/components/ui/field";
import { companyCountryPills, companySorts, filterCompanies, type Company, type CompanyMatch, type CompanyQuery } from "@/lib/companies";
import { CompanyCard } from "./company-card";

/**
 * The company directory on /companies, for visitors and for signed-in students alike. Search, sort and
 * country are GET parameters, so it works without JavaScript. `matches` (signed-in students only) adds each
 * company's best match and open roles from their recommendations. `gutter` lets the country pills scroll
 * edge to edge inside the frame's own padding below 1024px (public frame or AppShell).
 */
export function CompanyDirectory({ companies, query, matches, gutter, notice }: {
  companies: readonly Company[]; query: CompanyQuery; matches?: ReadonlyMap<string, CompanyMatch>;
  gutter: string; notice?: ReactNode;
}) {
  const base = "/companies";
  const shown = filterCompanies(companies, query, matches);
  const countries = companyCountryPills(companies, query);
  const filtered = !!query.q.trim() || !!query.country;
  return <>
    <div className="max-w-2xl pt-7 pb-6 sm:pt-10">
      <h1 className="page-title">Companies hiring now</h1>
      <p className="reading-text mt-3">{companies.length} {companies.length === 1 ? "company" : "companies"} with open roles, straight from their own job boards. {matches !== undefined ? "See where your profile fits best." : "Pick one to see everything it is hiring for."}</p>
      {notice}
    </div>

    <section aria-label="Find a company" className="flex flex-col gap-3 pb-5">
      {/* One GET form: the search bar, and "Sort by" beside it from 1024px (below it before), tied to the form with form=. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBar action={base} id="company-search" label="Search companies" placeholder="Company name" maxLength={100} defaultValue={query.q}
          className="lg:flex-1" hidden={query.country && <input type="hidden" name="country" value={query.country} />} />
        <div className="flex items-center gap-2 lg:w-72 lg:shrink-0">
          <label htmlFor="company-sort" className="shrink-0 text-sm text-muted">Sort by</label>
          <select id="company-sort" name="sort" form={searchBarFormId("company-search")} defaultValue={query.sort}
            className={`${fieldControl} min-w-0 flex-1 rounded-full px-4 ${SEARCH_BAR_HEIGHT}`}>
            {companySorts(query.personal).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>
      {/* Below 1024px the pills scroll sideways inside the gutter; the page itself never does. */}
      <nav aria-label="Countries" className={`${gutter} flex gap-2 overflow-x-auto pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0`}>
        {countries.map((pill) => <Pill key={pill.key} pill={pill} />)}
      </nav>
    </section>

    <h2 aria-live="polite" className="mb-4 text-lg font-bold text-foreground">{shown.length} {shown.length === 1 ? "company" : "companies"}</h2>
    {shown.length
      ? <Reveal className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((company) => <CompanyCard key={company.slug} company={company}
          {...(matches && { match: matches.get(company.key) ?? null })} />)}
      </Reveal>
      : <div className="rounded-card border border-dashed border-border bg-surface p-8 text-center">
        <h2 className="section-title">{filtered ? "No companies match these filters" : "No companies are hiring right now"}</h2>
        <p className="reading-text mx-auto mt-2 max-w-md">{filtered ? "Try another name or country." : "New postings arrive every morning. Check back soon."}</p>
        {filtered && <Link href={base} className="mt-5 inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover">Clear filters</Link>}
      </div>}

    <p className="mt-10 mb-12 max-w-3xl text-xs leading-relaxed text-muted">Company details come from the postings in our catalogue. Applications take place on each company&apos;s official website.</p>
  </>;
}
