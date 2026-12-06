import Link from "next/link";
import { notFound } from "next/navigation";
import { OpportunityDetailView } from "@/components/jobs/opportunity-detail-view";
import { ErrorState } from "@/components/ui/error-state";
import { ApiError, createApiClient } from "@/lib/api/client";
import { readCatalogOpportunity } from "@/lib/api/opportunity-assessment";
import type { Opportunity } from "@/lib/api/types";
import { getApiBaseUrl } from "@/lib/auth/server-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Opportunity details | InternCalling" };

const signInLink = "inline-flex min-h-11 items-center justify-center rounded-full px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Public posting page: anyone can read it; saving and matching ask for an account. */
export default async function PublicOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) notFound();
  let job: Opportunity;
  try {
    // No access token: the API serves a posting by id to anyone.
    job = await readCatalogOpportunity(createApiClient({ baseUrl: getApiBaseUrl(), getAccessToken: async () => null }), id);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) notFound();
    return <div className="py-7"><ErrorState title="Opportunity details could not be loaded" description="Check your connection and try again shortly." action={<Link href={"/explore/" + id} className="text-accent underline">Try again</Link>} /></div>;
  }
  const guestActions = <section aria-label="Save or match" className="rounded-xl border border-line bg-surface p-4">
    <p className="metadata-text">Sign in to save this posting and see how well it matches your profile.</p>
    <div className="mt-3 flex flex-wrap gap-2 @lg:flex-col">
      <Link href="/sign-in" className={`${signInLink} bg-primary text-on-primary hover:bg-primary-hover`}>Save</Link>
      <Link href="/sign-in" className={`${signInLink} border border-border text-accent hover:bg-card`}>See my match</Link>
    </div>
  </section>;
  return <div className="flex flex-col gap-3 py-4 sm:py-6">
    <Link href="/explore" className="inline-flex min-h-11 items-center self-start rounded-control text-sm text-accent underline underline-offset-4">Back to Explore</Link>
    <div className="flex min-h-64 flex-col overflow-hidden rounded-card border border-line bg-card">
      <OpportunityDetailView opportunity={job} assessment={null} standalone guestActions={guestActions} />
    </div>
  </div>;
}
