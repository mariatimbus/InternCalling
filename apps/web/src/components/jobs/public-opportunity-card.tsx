import { OpportunityCardContent, opportunityCardClasses } from "./opportunity-card-content";
import type { Opportunity } from "@/lib/api/types";
import Link from "next/link";
import { opportunitySummary } from "@/lib/opportunities";
import { companyLogoUrl } from "@/lib/company-logo";
import { organizationLogo } from "@/lib/organization-logo";

export function PublicOpportunityCard({ opportunity, headingLevel: Heading = "h3", showDescription = true }: { opportunity: Opportunity; headingLevel?: "h2" | "h3"; showDescription?: boolean }) {
  return <article className={opportunityCardClasses()}>
    <OpportunityCardContent job={{ ...opportunitySummary(opportunity), companyLogoUrl: companyLogoUrl(opportunity.company_domain, opportunity.source) ?? organizationLogo(opportunity.organization) }} showMatch={false} showDescription={showDescription} heading={<Heading className="card-title"><Link href={"/opportunities/" + encodeURIComponent(opportunity.id)} prefetch={false} className="rounded-control hover:text-accent">{opportunity.title}</Link></Heading>} />
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-line pt-3">
    {(opportunity.degree_level || opportunity.deadline) && <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted">{opportunity.degree_level && <div className="flex gap-2"><dt>Degree</dt><dd className="font-medium text-foreground">{opportunity.degree_level === "both" ? "Bachelor's or Master's" : opportunity.degree_level === "bachelor" ? "Bachelor's" : "Master's"}</dd></div>}{opportunity.deadline && <div className="flex gap-2"><dt>Deadline</dt><dd className="font-medium text-foreground">{new Date(opportunity.deadline).toLocaleDateString("en-GB", { timeZone: "UTC" })}</dd></div>}</dl>}
    <Link href={"/opportunities/" + encodeURIComponent(opportunity.id)} prefetch={false} className="ms-auto inline-flex min-h-10 items-center self-start rounded-control bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover">View details<span className="sr-only"> for {opportunity.title}</span></Link>
    </div>
  </article>;
}
