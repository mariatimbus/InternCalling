import Link from "next/link";
import { CompanyAvatar } from "@/components/jobs/company-avatar";
import { Icon } from "@/components/ui/icon";
import { PlaceIcon } from "@/components/ui/flag";
import { companyPlaces, latestPostingLabel, type Company } from "@/lib/companies";
import { companyInitials } from "./company-card";

export const possessive = (name: string) => name.endsWith("s") ? `${name}'` : `${name}'s`;

/**
 * Breadcrumb and company card on /companies/[slug], for visitors and signed-in students. `figures` follow
 * Open roles, Countries and Latest posting (a signed-in student also sees "Your best match"). Below 1024px
 * the card stacks: logo and name on top, the figures on a wrapping row underneath.
 */
export function CompanyHeader({ company, figures = [] }: { company: Company; figures?: { label: string; value: string }[] }) {
  const all = [
    { label: "Open roles", value: String(company.roles) },
    { label: "Countries", value: company.countries.length ? String(company.countries.length) : "Not stated" },
    { label: "Latest posting", value: latestPostingLabel(company.latestPostedAt) },
    ...figures,
  ];
  return <>
    <nav aria-label="Breadcrumb" className="pt-6">
      <ol className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <li><Link href="/companies" className="inline-flex min-h-11 items-center rounded-control font-medium text-accent hover:underline hover:underline-offset-4">Companies</Link></li>
        <li aria-hidden="true"><Icon name="chevron" className="size-3.5" /></li>
        <li aria-current="page" className="min-w-0 [overflow-wrap:anywhere]">{company.name}</li>
      </ol>
    </nav>

    <section aria-labelledby="company-name" className="mt-3 flex flex-col gap-6 rounded-panel border border-line bg-card p-5 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
      <div className="flex min-w-0 items-center gap-4 sm:gap-5">
        <CompanyAvatar companyName={company.name} initials={companyInitials(company.name)} logoUrl={company.logoUrl} size="lg" />
        <div className="min-w-0">
          <h1 id="company-name" className="page-title [overflow-wrap:anywhere]">{company.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.9375rem] text-muted">
            {company.domain && <a href={`https://${company.domain}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-control font-semibold text-accent hover:underline hover:underline-offset-4 lg:min-h-0">
              {company.domain}<Icon name="external-link" className="size-3.5" /><span className="sr-only"> (opens the company website in a new tab)</span>
            </a>}
            <span className="inline-flex min-w-0 items-start gap-1.5"><PlaceIcon flag={company.countries[0]} className="mt-0.5 size-4" /><span className="min-w-0 [overflow-wrap:anywhere]">{companyPlaces(company, 4)}</span></span>
          </p>
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        {all.map(({ label, value }) => <div key={label}>
          <dt className="text-[0.8125rem] text-muted">{label}</dt>
          <dd className="mt-1 text-[1.875rem] leading-tight font-bold tracking-[-0.03em] tabular-nums text-foreground">{value}</dd>
        </div>)}
      </dl>
    </section>
  </>;
}

