import Link from "next/link";
import { CompanyAvatar } from "@/components/jobs/company-avatar";
import { liftOnHover } from "@/components/jobs/public-opportunity-card";
import { Icon } from "@/components/ui/icon";
import { PlaceIcon } from "@/components/ui/flag";
import { companyPlaces, type Company, type CompanyMatch } from "@/lib/companies";
import { postedLabel } from "@/lib/opportunities";

export const companyInitials = (name: string) => name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).map((word) => Array.from(word)[0] ?? "").join("").slice(0, 2).toUpperCase() || "–";

/** "Best match 82%", or "No match score yet" when there is no score to show. */
export const bestMatchLabel = (match: CompanyMatch | null) => match?.best != null ? `Best match ${Math.round(match.best)}%` : "No match score yet";

/**
 * Directory tile: the whole card is one link to the company page, lifting on hover like the opportunity tiles.
 * For a signed-in student (`match` given, null when the company has no scored role) it adds the best match,
 * counts open roles from their recommendations, and notes "· N not eligible" only when some roles are.
 */
export function CompanyCard({ company, match }: { company: Company; match?: CompanyMatch | null }) {
  const latest = postedLabel(company.latestPostedAt);
  const roles = match ? match.roles : company.roles;
  return <Link href={`/companies/${company.slug}`} prefetch={false}
    className={`flex h-full min-w-0 flex-col gap-3.5 rounded-card border border-line bg-card p-5 text-foreground ${liftOnHover}`}>
    <div className="flex items-center gap-3">
      <CompanyAvatar companyName={company.name} initials={companyInitials(company.name)} logoUrl={company.logoUrl} size="sm" />
      <div className="min-w-0">
        <h3 className="text-[1.0625rem] leading-tight font-semibold [overflow-wrap:anywhere]">{company.name}</h3>
        {company.domain && <p className="mt-0.5 text-[0.8125rem] text-muted [overflow-wrap:anywhere]">{company.domain}</p>}
      </div>
    </div>
    {match !== undefined && <p className={`inline-flex items-center gap-1.5 text-sm font-semibold ${match?.best != null ? "text-accent" : "text-muted"}`}>
      <Icon name="target" className="size-4" />{bestMatchLabel(match)}
    </p>}
    <p className="flex flex-wrap items-baseline gap-x-1.5">
      <span className="text-[1.625rem] font-bold tracking-[-0.03em] tabular-nums">{roles}</span>
      <span className="text-sm text-muted">{roles === 1 ? "open role" : "open roles"}</span>
      {!!match?.notEligible && <span className="text-sm text-muted">· {match.notEligible} not eligible</span>}
    </p>
    <div className="mt-auto flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-line pt-3 text-[0.8125rem] text-muted">
      <span className="flex min-w-0 items-start gap-1.5"><PlaceIcon flag={company.countries[0]} className="mt-px size-4" /><span className="min-w-0 [overflow-wrap:anywhere]">{companyPlaces(company)}</span></span>
      {latest && <span>{latest}</span>}
    </div>
  </Link>;
}
