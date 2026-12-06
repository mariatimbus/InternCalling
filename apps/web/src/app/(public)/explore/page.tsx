import Link from "next/link";
import { getPublicCatalog, getPublicCounts } from "@/lib/api/catalog";
import { opportunityTypes, opportunityTypeLabel } from "@/lib/opportunities";
import { ExploreResults } from "@/components/jobs/explore-results";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { loadExplorePage } from "./load-more-action";

export const dynamic = "force-dynamic";
export const metadata = { title: "Explore opportunities | InternCalling" };
export default async function ExplorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const search = typeof query.q === "string" ? query.q.slice(0, 200) : "";
  const type = typeof query.type === "string" && opportunityTypes.some((value) => value === query.type) ? query.type : "";
  const country = typeof query.country === "string" && /^[A-Z]{2}$/.test(query.country) ? query.country : "";
  const remote = query.remote === "1";
  const page = typeof query.page === "string" && /^\d+$/.test(query.page) ? Math.min(10000, Math.max(1, Number(query.page))) : 1;
  const [result, counts] = await Promise.all([getPublicCatalog({ search, type, country, remote, page }).catch(() => null), getPublicCounts().catch(() => null)]);
  // Only types with at least one active posting; the selected one stays so the form is honest.
  const countryName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; } };
  const countries = Object.entries(counts?.countries ?? {}).map(([code, total]) => ({ code, total, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name, "en"));
  if (country && !countries.some(({ code }) => code === country)) countries.push({ code: country, total: 0, name: countryName(country) });
  const shownTypes = counts ? opportunityTypes.filter((value) => (counts.types[value] ?? 0) > 0 || value === type) : opportunityTypes;
  return <div className="py-7 sm:py-10"><div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="page-title">Find your next opportunity.</h1><p className="reading-text mt-3 max-w-2xl">Internships, research and early career roles. Find a place to start.</p></div><Link href="/jobs" className="inline-flex min-h-10 items-center text-sm font-medium text-accent underline underline-offset-4">Find my matches</Link></div>
    <form action="/explore" className="my-6 grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]"><Input label="Search opportunities" name="q" type="search" placeholder="Role, company or skill" maxLength={200} defaultValue={search} wrapperClassName="col-span-2 lg:col-span-1" /><Select label="Opportunity type" name="type" defaultValue={type}><option value="">All opportunities</option>{shownTypes.map((value) => <option key={value} value={value}>{opportunityTypeLabel(value)}{counts ? ` (${counts.types[value] ?? 0})` : ""}</option>)}</Select><Select label="Country" name="country" defaultValue={country}><option value="">All countries</option>{countries.map(({ code, name, total }) => <option key={code} value={code}>{name} ({total})</option>)}</Select><label className="inline-flex min-h-11 items-center gap-2 text-sm text-foreground"><input type="checkbox" name="remote" value="1" defaultChecked={remote} className="size-4 accent-primary" />Remote only</label><Button type="submit">Search</Button></form>
    {result ? <><p className="mb-6 text-sm text-muted">{result.total} {result.total === 1 ? "opportunity" : "opportunities"} · newest first</p>{result.items.length ? <ExploreResults key={JSON.stringify([search, type, country, remote, page])} initial={result} loadMore={loadExplorePage.bind(null, { search, type, country, remote })} /> : <EmptyState title="No opportunities found" description="Try another search, type or country." action={<Link href="/explore" className="text-accent underline">Clear filters</Link>} />}</> : <ErrorState title="Opportunities could not be loaded" description="Check your connection and try again shortly." action={<Link href="/explore" className="text-accent underline">Try again</Link>} />}
  </div>;
}
