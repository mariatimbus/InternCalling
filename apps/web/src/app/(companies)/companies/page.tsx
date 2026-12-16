import Link from "next/link";
import { CompanyDirectory } from "@/components/companies/company-directory";
import { ErrorState } from "@/components/ui/error-state";
import { getPublicCounts } from "@/lib/api/catalog";
import { getCompanyDirectory, readCompanyQuery, type CompanyMatch } from "@/lib/companies";
import { companyMatches, hasMatchProfile, readRecommendations } from "@/lib/company-matches";
import { getCompanyViewer } from "@/lib/company-viewer";
import { readProfileSkills } from "@/lib/profile-skills";

export const dynamic = "force-dynamic";
export const metadata = { title: "Companies hiring now | InternCalling" };

/** Public frame: the page's own column. AppShell: the same padding as Jobs. */
const workspaceColumn = "mx-auto max-w-7xl px-5 pb-7 sm:px-8";

/**
 * Every company with open postings (GET /opportunities/organizations, see lib/companies.ts). Visitors get the
 * public directory. A signed-in student with a completed profile gets the same directory in the AppShell,
 * sorted by their best match by default, with each company's best match and open roles from one paged read of
 * their recommendations for every type that has postings (lib/company-matches.ts), never one request per company.
 */
export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await getCompanyViewer();
  const query = readCompanyQuery(await searchParams, !!viewer);
  const directory = await getCompanyDirectory().catch(() => null);
  if (!directory) return <div className={viewer ? `${workspaceColumn} pt-7` : "py-10"}>
    <h1 className="page-title">Companies hiring now</h1>
    <div className="mt-6"><ErrorState title="Companies could not be loaded" description="Check your connection and try again shortly." action={<Link href="/companies" className="text-accent underline">Try again</Link>} /></div>
  </div>;
  if (!viewer) return <CompanyDirectory companies={directory.companies} query={query} gutter="-mx-6 px-6 sm:-mx-10 sm:px-10" />;

  // The types with active postings (cached public counts); /recommended ranks one type per request.
  const counts = await getPublicCounts().catch(() => null);
  const types = counts ? Object.entries(counts.types).filter(([, n]) => n > 0).map(([type]) => type) : ["internship"];
  const [recommendations, skills] = await Promise.allSettled([readRecommendations(viewer.api, types), readProfileSkills(viewer.api)]);
  const withCv = skills.status === "fulfilled" && hasMatchProfile(skills.value);
  const scored = recommendations.status === "fulfilled" ? companyMatches(recommendations.value.items) : null;
  // Without a CV the scores would mislead: keep the open-role figures, drop the best match.
  const matches = scored && (withCv ? scored : new Map<string, CompanyMatch>([...scored].map(([key, match]) => [key, { ...match, best: null }])));
  const notice = !scored
    ? <p role="status" className="mt-4 text-sm text-muted">Your match scores could not be loaded right now. The companies are still listed.</p>
    : !withCv ? <p className="mt-4 text-sm text-muted">Add your CV to your <Link href="/profile" className="font-medium text-accent underline underline-offset-4">profile</Link> to see a match score for every company.</p>
      : undefined;
  return <div className={workspaceColumn}>
    <CompanyDirectory companies={directory.companies} query={query} matches={matches ?? undefined} gutter="-mx-5 px-5 sm:-mx-8 sm:px-8" notice={notice} />
  </div>;
}
