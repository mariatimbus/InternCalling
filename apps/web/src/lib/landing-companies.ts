import type { Opportunity } from "./api/types";
import { companyLogoUrl } from "./company-logo";
import { organizationLogo } from "./organization-logo";

export type MarqueeCompany = { name: string; initials: string; logoUrl: string | null };

/** The band shows at most this many companies (each list is rendered twice for the loop). */
export const MARQUEE_MAX_COMPANIES = 20;

/**
 * Unique companies from a newest-first catalog page, in order of first appearance. Names are compared
 * case- and whitespace-insensitively. Logos and initials follow the opportunity cards.
 */
export function uniqueCompanies(items: readonly Pick<Opportunity, "organization" | "company_domain" | "source">[], max = MARQUEE_MAX_COMPANIES): MarqueeCompany[] {
  const seen = new Set<string>();
  const companies: MarqueeCompany[] = [];
  for (const item of items) {
    const name = item.organization?.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    companies.push({ name, initials: name.slice(0, 2).toUpperCase(), logoUrl: companyLogoUrl(item.company_domain, item.source) ?? organizationLogo(name) });
    if (companies.length >= max) break;
  }
  return companies;
}
