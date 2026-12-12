import Link from "next/link";
import { notFound } from "next/navigation";
import { CompanyHeader, possessive } from "@/components/companies/company-header";
import { PublicOpportunityCard } from "@/components/jobs/public-opportunity-card";
import { Reveal } from "@/components/landing/reveal";
import { RecommendedJobs, type RankedOpportunity } from "@/components/workspace/recommended-jobs";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import type { Application } from "@/lib/api/types";
import { getCompany, groupCompanies, type Company } from "@/lib/companies";
import { companyMatches, companyRecommendations, hasMatchProfile, readRecommendations } from "@/lib/company-matches";
import { getCompanyViewer } from "@/lib/company-viewer";
import { opportunityCopilotEnabled } from "@/lib/feature-flags";
import { readProfileSkills } from "@/lib/profile-skills";
import { loadOpportunityAssessment, loadOpportunityCatalog } from "@/app/(workspace)/jobs/assessment-action";
import { saveOpportunity } from "@/app/(workspace)/jobs/save-action";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params) {
  const company = await getCompany((await params).slug).catch(() => null);
  return { title: company ? `${company.name} | InternCalling` : "Company | InternCalling" };
}

const backLink = "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-border bg-surface px-4.5 text-sm font-semibold text-foreground hover:border-primary hover:text-accent motion-safe:transition-colors lg:w-auto";

/**
 * A company's profile, one address for everyone. No description is shown: the catalog has none, and
 * nothing is made up. Visitors see every open role from the catalog (matched on the organization name,
 * see the TODO in lib/companies.ts). A signed-in student with a completed profile sees the same header in
 * the AppShell with "Your best match", and the roles exactly as on Jobs (RecommendedJobs).
 */
export default async function CompanyPage({ params }: Params) {
  const { slug } = await params;
  const viewer = await getCompanyViewer();
  let company: Company | null;
  try { company = await getCompany(slug); }
  catch {
    return <div className={viewer ? "mx-auto max-w-7xl px-5 py-7 sm:px-8" : "py-10"}><ErrorState title="This company could not be loaded" description="Check your connection and try again shortly." action={<Link href={`/companies/${slug}`} className="text-accent underline">Try again</Link>} /></div>;
  }
  if (!company) notFound();
  if (viewer) return <PersonalCompany company={company} api={viewer.api} />;

  return <>
    <CompanyHeader company={company} />

    <section aria-labelledby="company-roles" className="pt-10 pb-4">
      <div className="mb-4.5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 id="company-roles" className="text-2xl font-bold tracking-[-0.025em] text-foreground">Open roles at {company.name}</h2>
          <p className="mt-1.5 text-sm text-muted">From {possessive(company.name)} own job board, refreshed every morning · newest first</p>
        </div>
        <Link href="/companies" className={backLink}><Icon name="arrow-left" className="size-4" />Back to all companies</Link>
      </div>
      <Reveal className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {company.postings.map((job) => <PublicOpportunityCard key={job.id} opportunity={job} compact showCompany={false} />)}
      </Reveal>
    </section>

    <section aria-labelledby="company-match" className="mt-6 flex flex-col items-start gap-5 rounded-panel bg-nav-track p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <h2 id="company-match" className="text-xl font-bold text-foreground">Do you fit {possessive(company.name)} roles?</h2>
        <p className="reading-text mt-1.5">Upload your CV once and every role shows whether you are eligible and which requirements you already meet.</p>
      </div>
      <Link href="/jobs" className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-control bg-primary px-5.5 text-[0.9375rem] font-semibold text-on-primary hover:bg-primary-hover motion-safe:transition-colors">
        See your match score<Icon name="arrow" className="size-4" />
      </Link>
    </section>

    <p className="mt-8 mb-12 max-w-3xl text-xs leading-relaxed text-muted">Applications take place on the official source website. Availability and requirements can change; check the original posting before applying.</p>
  </>;
}

/**
 * The signed-in view. The roles are the student's recommendations searched by the company name, kept only
 * when the organization equals it (trim and case-insensitive); expired postings are not among them. The
 * figures come from those roles too, like the directory. TODO(api): use an `organization` filter on
 * /recommended once it exists.
 */
async function PersonalCompany({ company, api }: { company: Company; api: NonNullable<Awaited<ReturnType<typeof getCompanyViewer>>>["api"] }) {
  const copilotEnabled = opportunityCopilotEnabled();
  const types = [...new Set(company.postings.map((posting) => posting.opportunity_type))];
  const [recommendations, tracker, skills] = await Promise.allSettled([
    readRecommendations(api, types, company.name),
    api.request<{ items: Application[]; total: number }>("/api/v1/applications"),
    readProfileSkills(api),
  ]);
  const applications = tracker.status === "fulfilled" ? tracker.value.items : [];
  const statuses = new Map(applications.map((row) => [row.opportunity_id, row.status]));
  const roles = recommendations.status === "fulfilled" ? companyRecommendations(recommendations.value.items, company.key) : null;
  const items: RankedOpportunity[] = (roles ?? []).map((item) => ({ ...item, status: statuses.get(item.opportunity.id) }));
  const withCv = skills.status === "fulfilled" && hasMatchProfile(skills.value);
  const best = withCv && roles ? companyMatches(roles).get(company.key)?.best ?? null : null;
  // Open roles, countries and latest posting from the same roles the list shows (no expired postings).
  const current = roles ? groupCompanies(roles.map((item) => item.opportunity))[0] : undefined;
  const shown: Company = roles ? { ...company, roles: roles.length, countries: current?.countries ?? [], latestPostedAt: current?.latestPostedAt ?? null } : company;

  const rolesHeader = <div className="mb-4.5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
    <div>
      <h2 id="company-roles" className="text-2xl font-bold tracking-[-0.025em] text-foreground">Open roles at {company.name}</h2>
      <p className="mt-1.5 text-sm text-muted">From {possessive(company.name)} own job board · best match first</p>
    </div>
    <Link href="/companies" className={backLink}><Icon name="arrow-left" className="size-4" />Back to all companies</Link>
  </div>;

  return <div className="mx-auto max-w-7xl px-5 pb-7 sm:px-8">
    <CompanyHeader company={shown} figures={[{ label: "Your best match", value: best !== null ? `${Math.round(best)}%` : "No score yet" }]} />
    <div className="pt-10">
      {!roles
        ? <>{rolesHeader}<ErrorState title="Your matches for this company could not be loaded" description="Check your connection and try again shortly." action={<Link href={`/companies/${company.slug}`} className="text-accent underline">Try again</Link>} /></>
        : items.length
          ? <RecommendedJobs items={items} applications={applications} label={`Open roles at ${company.name}`} copilotEnabled={copilotEnabled}
            profileSkills={skills.status === "fulfilled" ? skills.value : null} loadAssessment={loadOpportunityAssessment} loadCatalog={loadOpportunityCatalog}
            saveAction={saveOpportunity}>{rolesHeader}</RecommendedJobs>
          : <>{rolesHeader}<EmptyState title="No roles to match right now" description="This company's postings have closed or are not open to applications yet." /></>}
    </div>
  </div>;
}
