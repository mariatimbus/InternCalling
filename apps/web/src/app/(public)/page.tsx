import Link from "next/link";
import { PublicOpportunityCard } from "@/components/jobs/public-opportunity-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { CompanyMarquee } from "@/components/landing/company-marquee";
import { LandingHero } from "@/components/landing/landing-hero";
import { MatchingSection } from "@/components/landing/matching-section";
import { uniqueCompanies } from "@/lib/landing-companies";
import { getPublicCatalog, getPublicCounts } from "@/lib/api/catalog";
export const dynamic = "force-dynamic";

export default async function Home() {
  // The hero adds two reads: counts for the map, and one newest-first page for each country's latest posting.
  const [catalog, counts, latest] = await Promise.all([
    getPublicCatalog({ pageSize: 6 }).then((data) => ({ data, failed: false })).catch(() => ({ data: null, failed: true })),
    getPublicCounts().catch(() => null),
    getPublicCatalog({ pageSize: 30 }).catch(() => null),
  ]);
  return (
    <>
      <LandingHero counts={counts} latest={latest} openTotal={latest?.total ?? catalog.data?.total ?? null} />
      {/* The band reuses the hero's newest-first page: no extra request. */}
      <CompanyMarquee companies={uniqueCompanies(latest?.items ?? [])} />
      <MatchingSection />
      <section aria-labelledby="opportunities-heading" className="pb-16 sm:pb-20">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-3"><h2 id="opportunities-heading" className="section-title">Opportunities to explore</h2>{catalog.data && <Link href="/explore" className="text-sm text-accent">View all {catalog.data.total} opportunities</Link>}</div>
        <div className="grid items-stretch gap-3">
          {catalog.data?.items.map((job) => <PublicOpportunityCard key={job.id} opportunity={job} showDescription={false} />)}
        </div>
        {catalog.failed && <ErrorState title="Opportunities could not be loaded" description="Please try again shortly." />}
        {catalog.data?.items.length === 0 && <EmptyState title="No opportunities available yet" description="New opportunities will appear here once published." />}
      </section>
      <section id="how-it-works" aria-labelledby="how-heading" className="rounded-panel bg-surface/50 p-6 sm:p-10">
        <h2 id="how-heading" className="section-title max-w-xl">A little more clarity for your next step.</h2>
        <div className="mt-8 grid gap-8 sm:grid-cols-3">
          {[{ title: "Explore", description: "Browse opportunities and open the original employer or organizer page." }, { title: "Build your profile", description: "Add your studies, location and skills to personalize your matches." }, { title: "Review the details", description: "Check the official requirements and application instructions before applying." }].map((item) => <article key={item.title}><h3 className="card-title">{item.title}</h3><p className="reading-text mt-3">{item.description}</p></article>)}
        </div>
      </section>
      <p className="my-8 max-w-3xl text-xs leading-relaxed text-muted">Applications take place on the official source website. Availability and requirements can change; check the original posting before applying.</p>
    </>
  );
}
