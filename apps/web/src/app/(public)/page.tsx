import { PublicOpportunityCard } from "@/components/jobs/public-opportunity-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { CompanyMarquee } from "@/components/landing/company-marquee";
import { HowItWorks } from "@/components/landing/how-it-works";
import { LandingHero } from "@/components/landing/landing-hero";
import { MatchingSection } from "@/components/landing/matching-section";
import { Reveal } from "@/components/landing/reveal";
import { ViewAllLink } from "@/components/landing/view-all-link";
import { uniqueCompanies } from "@/lib/landing-companies";
import { getPublicCatalog, getPublicCounts } from "@/lib/api/catalog";
import { getCompanyDirectory } from "@/lib/companies";
import { getPublicViewer } from "@/lib/company-viewer";
import { ACCOUNT_DELETED_NOTICE } from "@/lib/account-deletion";
export const dynamic = "force-dynamic";

/** Newest postings shown under "Opportunities to explore", taken from the hero's page. */
const LANDING_OPPORTUNITY_COUNT = 6;

export default async function Home({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  // Counts for the map, and one newest-first page that feeds the hero, the company band and the opportunity grid.
  // The company directory (cached catalog pages) only decides which names in the band link to a company page.
  // The same cached session check as the header: no redirect, the signed-in student just gets "See your matches" or "Finish your profile".
  const [counts, latest, directory, viewer] = await Promise.all([
    getPublicCounts().catch(() => null),
    getPublicCatalog({ pageSize: 30 }).catch(() => null),
    getCompanyDirectory().catch(() => null),
    getPublicViewer(),
  ]);
  // Settings -> Delete account lands here once the account and its session are gone.
  const accountDeleted = (await searchParams)?.["account-deleted"] === "1";
  const pageSlugs = new Set(directory?.companies.map((company) => company.slug));
  const newest = latest?.items.slice(0, LANDING_OPPORTUNITY_COUNT) ?? [];
  return (
    <>
      {accountDeleted && <p role="status" className="mt-6 rounded-control border border-border bg-surface px-4 py-3 text-sm font-medium text-foreground">{ACCOUNT_DELETED_NOTICE}</p>}
      <LandingHero counts={counts} latest={latest} openTotal={latest?.total ?? null} viewer={viewer ? (viewer.profileComplete ? "complete" : "incomplete") : null} />
      <CompanyMarquee companies={uniqueCompanies(latest?.items ?? [], undefined, pageSlugs)} />
      <MatchingSection />
      <section aria-labelledby="opportunities-heading" className="pt-14 pb-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h2 id="opportunities-heading" className="text-[1.75rem] leading-tight font-bold tracking-[-0.03em] text-foreground">Opportunities to explore</h2>
          {latest && <ViewAllLink total={latest.total} />}
        </div>
        {newest.length > 0 && <Reveal className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {newest.map((job) => <PublicOpportunityCard key={job.id} opportunity={job} compact />)}
        </Reveal>}
        {!latest && <ErrorState title="Opportunities could not be loaded" description="Please try again shortly." />}
        {latest?.items.length === 0 && <EmptyState title="No opportunities available yet" description="New opportunities will appear here once published." />}
      </section>
      <HowItWorks />
      <p className="mt-8 mb-12 max-w-3xl text-xs leading-relaxed text-muted">Applications take place on the official source website. Availability and requirements can change; check the original posting before applying.</p>
    </>
  );
}
