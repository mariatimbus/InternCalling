import type { Opportunity } from "./api/types";
import { companyLogoUrl } from "./company-logo";
import { companyHref, companySlug } from "./company-slug";
import { organizationLogo } from "./organization-logo";

/** `href` is the company page, set only for companies that have one. */
export type MarqueeCompany = { name: string; initials: string; logoUrl: string | null; href: string | null };

/** The band shows at most this many companies (each list is rendered twice for the loop). */
export const MARQUEE_MAX_COMPANIES = 20;

/**
 * Unique companies from a newest-first catalog page, in order of first appearance. Names are compared
 * case- and whitespace-insensitively. Logos and initials follow the opportunity cards. A company links to
 * its page only when its slug is in `pageSlugs` (the company directory).
 */
export function uniqueCompanies(items: readonly Pick<Opportunity, "organization" | "company_domain" | "source">[], max = MARQUEE_MAX_COMPANIES, pageSlugs: ReadonlySet<string> = new Set()): MarqueeCompany[] {
  const seen = new Set<string>();
  const companies: MarqueeCompany[] = [];
  for (const item of items) {
    const name = item.organization?.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    companies.push({ name, initials: name.slice(0, 2).toUpperCase(), logoUrl: companyLogoUrl(item.company_domain, item.source) ?? organizationLogo(name),
      href: pageSlugs.has(companySlug(name)) ? companyHref(name) : null });
    if (companies.length >= max) break;
  }
  return companies;
}
