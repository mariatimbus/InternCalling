import { OpportunityCardContent, opportunityCardClasses } from "./opportunity-card-content";
import { CompanyAvatar } from "./company-avatar";
import type { Opportunity } from "@/lib/api/types";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { PlaceIcon } from "@/components/ui/flag";
import { NO_DEADLINE_LABEL, opportunitySummary } from "@/lib/opportunities";
import { companyLogoUrl } from "@/lib/company-logo";
import { companyHref } from "@/lib/company-slug";
import { organizationLogo } from "@/lib/organization-logo";

/** Hover lift shared by the landing page tiles: 4px up and the primary border, motion only when allowed, no shadow. */
export const liftOnHover = "hover:border-primary motion-safe:transition-[translate,border-color] motion-safe:duration-200 motion-safe:hover:-translate-y-1";

const formatDeadline = (deadline: string) => new Date(deadline).toLocaleDateString("en-GB", { timeZone: "UTC" });

/**
 * Public catalog card. `compact` is the landing page tile: logo, company, posted label, type, title,
 * location and deadline, with the whole card lifting on hover and its title link covering the card.
 * The company name links to its company page, above the title's cover. `showCompany={false}` (the
 * company's own page) leaves the logo and name out and keeps the type and posted label.
 */
export function PublicOpportunityCard({ opportunity, headingLevel: Heading = "h3", showDescription = true, compact = false, showCompany = true }: { opportunity: Opportunity; headingLevel?: "h2" | "h3"; showDescription?: boolean; compact?: boolean; showCompany?: boolean }) {
  const job = { ...opportunitySummary(opportunity), companyLogoUrl: companyLogoUrl(opportunity.company_domain, opportunity.source) ?? organizationLogo(opportunity.organization) };
  const companyPage = companyHref(opportunity.organization);

  if (compact) return <article className={`relative flex h-full min-w-0 flex-col gap-3.5 rounded-card border border-line bg-card p-5 focus-within:border-primary ${liftOnHover}`}>
    {showCompany ? <div className="flex items-center gap-3">
      <CompanyAvatar companyName={job.company} initials={job.initials} logoUrl={job.companyLogoUrl} size="sm" />
      <div className="min-w-0">
        {companyPage
          ? <p className="text-sm font-semibold [overflow-wrap:anywhere]"><Link href={companyPage} prefetch={false} className="relative z-10 rounded-control text-accent hover:underline hover:underline-offset-4">{job.company}</Link></p>
          : <p className="text-sm font-semibold text-accent [overflow-wrap:anywhere]">{job.company}</p>}
        {job.postedLabel && <p className="mt-0.5 text-xs text-muted">{job.postedLabel}</p>}
      </div>
      <Badge variant="accent" className="ms-auto shrink-0">{job.category ?? "Internship"}</Badge>
    </div> : <div className="flex flex-wrap items-center gap-2.5">
      <Badge variant="accent" className="shrink-0">{job.category ?? "Internship"}</Badge>
      {job.postedLabel && <span className="text-xs text-muted">{job.postedLabel}</span>}
    </div>}
    <Heading className="card-title"><Link href={"/explore/" + encodeURIComponent(opportunity.id)} prefetch={false} className="rounded-control after:absolute after:inset-0 after:rounded-card">{opportunity.title}</Link></Heading>
    <div className="mt-auto flex flex-wrap gap-x-4.5 gap-y-2 border-t border-line pt-3 metadata-text">
      <span className="flex min-w-0 items-start gap-1.5"><PlaceIcon flag={job.country} className="mt-px size-4" /><span className="min-w-0 [overflow-wrap:anywhere]">{job.location}</span></span>
      <span className="flex items-start gap-1.5"><Icon name="calendar" className="mt-px size-4" />{opportunity.deadline
        ? <span>Deadline <span className="font-medium text-foreground">{formatDeadline(opportunity.deadline)}</span></span>
        : <span className="text-muted">{NO_DEADLINE_LABEL}</span>}</span>
    </div>
  </article>;

  return <article className={opportunityCardClasses()}>
    <OpportunityCardContent job={job} showMatch={false} showDescription={showDescription} heading={<Heading className="card-title"><Link href={"/opportunities/" + encodeURIComponent(opportunity.id)} prefetch={false} className="rounded-control hover:text-accent">{opportunity.title}</Link></Heading>} />
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-line pt-3">
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted">{opportunity.degree_level && <div className="flex gap-2"><dt>Degree</dt><dd className="font-medium text-foreground">{opportunity.degree_level === "both" ? "Bachelor's or Master's" : opportunity.degree_level === "bachelor" ? "Bachelor's" : "Master's"}</dd></div>}<div className="flex gap-2"><dt>Deadline</dt>{opportunity.deadline ? <dd className="font-medium text-foreground">{formatDeadline(opportunity.deadline)}</dd> : <dd className="text-muted">{NO_DEADLINE_LABEL}</dd>}</div></dl>
    <Link href={"/opportunities/" + encodeURIComponent(opportunity.id)} prefetch={false} className="ms-auto inline-flex min-h-10 items-center self-start rounded-control bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover">View details<span className="sr-only"> for {opportunity.title}</span></Link>
    </div>
  </article>;
}
