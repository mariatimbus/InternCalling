import "server-only";
import { cache } from "react";
import { getPublicCatalog } from "./api/catalog";
import type { Opportunity, OpportunityPage } from "./api/types";
import { companyLogoUrl, logoDomain } from "./company-logo";
import { companyKey, companySlug } from "./company-slug";
import type { FilterPill } from "./explore-filters";
import { countryName } from "./landing-map";
import { postedLabel } from "./opportunities";
import { organizationLogo } from "./organization-logo";

/*
 * TEMPORARY front-end company directory. The API has no company list and no exact company filter, so
 * the public catalog is read page by page and grouped by organization here.
 * TODO(api): replace with a companies endpoint and an `organization` filter on /api/v1/opportunities
 * once the API offers them; then delete readCatalog and match postings on the server instead.
 */

/** The API's MAX_PAGE_SIZE for /api/v1/opportunities. */
export const COMPANY_CATALOG_PAGE_SIZE = 100;
/** At most this many catalog pages (1,000 postings) are read per directory build. */
export const MAX_COMPANY_CATALOG_PAGES = 10;

export type Company = {
  key: string; slug: string; name: string;
  /** A verified website domain (from the posting or the employer registry), or null: never guessed from the name. */
  domain: string | null; logoUrl: string | null;
  roles: number; countries: string[]; cities: string[]; latestPostedAt: string | null;
  /** This company's postings, newest first, as the catalog lists them. */
  postings: Opportunity[];
};

/**
 * Every page of the active catalog, up to MAX_COMPANY_CATALOG_PAGES. Each request goes through the public
 * API client, whose Data Cache keeps it for PUBLIC_REVALIDATE_SECONDS (an hour), so egress does not grow
 * with visits. `truncated` is true when the catalog holds more postings than the cap reads.
 */
export async function readCatalog(fetchPage: (page: number) => Promise<OpportunityPage> = (page) => getPublicCatalog({ page, pageSize: COMPANY_CATALOG_PAGE_SIZE })) {
  const first = await fetchPage(1);
  const pages = Math.min(MAX_COMPANY_CATALOG_PAGES, Math.max(1, Math.ceil(first.total / COMPANY_CATALOG_PAGE_SIZE)));
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => fetchPage(index + 2)));
  const seen = new Set<string>();
  const items = [first, ...rest].flatMap((page) => page.items).filter((item) => !seen.has(item.id) && !!seen.add(item.id));
  return { items, total: first.total, truncated: first.total > pages * COMPANY_CATALOG_PAGE_SIZE };
}

/** Values by how often they appear, most frequent first (ties keep first appearance); compared case-insensitively. */
function byFrequency(values: (string | null | undefined)[]) {
  const counts = new Map<string, { value: string; n: number }>();
  for (const raw of values) {
    const value = raw?.trim();
    if (!value) continue;
    const entry = counts.get(value.toLowerCase());
    if (entry) entry.n++; else counts.set(value.toLowerCase(), { value, n: 1 });
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map(({ value }) => value);
}

const time = (value: string | null | undefined) => { const t = value ? Date.parse(value) : NaN; return Number.isNaN(t) ? -Infinity : t; };

/**
 * Groups postings by organization (trim, whitespace and case-insensitive; postings without one are left out).
 * The name shown is the first spelling met, the newest. Sorted by open roles, then name. When two names give
 * the same slug, the later company gets "-2", "-3"…
 */
export function groupCompanies(items: readonly Opportunity[]): Company[] {
  const groups = new Map<string, Opportunity[]>();
  for (const item of items) {
    const key = companyKey(item.organization);
    if (!key || !companySlug(item.organization)) continue;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const companies = [...groups].map(([key, postings]) => {
    const name = postings[0].organization!.trim().replace(/\s+/g, " ");
    const verified = postings.map((item) => companyLogoUrl(item.company_domain, item.source)).find(Boolean) ?? null;
    const domain = verified ? logoDomain(verified.slice("/company-logos/".length)) : null;
    const latest = postings.reduce<string | null>((best, item) => time(item.posted_at) > time(best) ? item.posted_at : best, null);
    return { key, slug: companySlug(name), name, domain, logoUrl: verified ?? organizationLogo(name), roles: postings.length,
      countries: byFrequency(postings.map((item) => item.country)), cities: byFrequency(postings.map((item) => item.city)), latestPostedAt: latest, postings };
  }).sort((a, b) => b.roles - a.roles || a.name.localeCompare(b.name, "en"));
  const used = new Map<string, number>();
  for (const company of companies) {
    const n = (used.get(company.slug) ?? 0) + 1;
    used.set(company.slug, n);
    if (n > 1) company.slug = `${company.slug}-${n}`;
  }
  return companies;
}

/** The grouped directory, built once per request (the page and its metadata share it). */
export const getCompanyDirectory = cache(async () => {
  const catalog = await readCatalog();
  return { companies: groupCompanies(catalog.items), truncated: catalog.truncated };
});

/**
 * One company by slug, or null for an unknown slug. Its roles are the postings whose organization equals
 * the company's name (trim and case-insensitive), taken from the same catalog read.
 * TODO(api): fetch them with an `organization` filter on /api/v1/opportunities once the API has one.
 */
export async function getCompany(slug: string) {
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return null;
  const { companies } = await getCompanyDirectory();
  return companies.find((company) => company.slug === slug) ?? null;
}

export type CompanySort = "match" | "roles" | "name" | "recent";
const PUBLIC_SORTS: { value: CompanySort; label: string }[] = [
  { value: "roles", label: "Most open roles" }, { value: "name", label: "Name A–Z" }, { value: "recent", label: "Posted most recently" },
];
/**
 * The sorts on offer, default first. `personal` is a signed-in student with a completed profile: the
 * same /companies page then leads with their own match.
 */
export const companySorts = (personal = false) => personal ? [{ value: "match" as const, label: "Best match for you" }, ...PUBLIC_SORTS] : PUBLIC_SORTS;
export type CompanyQuery = { q: string; sort: CompanySort; country: string; personal: boolean };

export function readCompanyQuery(query: Record<string, string | string[] | undefined>, personal = false): CompanyQuery {
  const q = typeof query.q === "string" ? query.q.slice(0, 100) : "";
  const sorts = companySorts(personal);
  const sort = sorts.find(({ value }) => value === query.sort)?.value ?? sorts[0].value;
  const country = typeof query.country === "string" && /^[A-Z]{2}$/.test(query.country) ? query.country : "";
  return { q, sort, country, personal };
}

/** /companies with these choices; the viewer's default sort is left out of the URL. */
export function companiesHref(query: CompanyQuery, change: Partial<Omit<CompanyQuery, "personal">> = {}) {
  const next = { ...query, ...change };
  const params = new URLSearchParams();
  if (next.q.trim()) params.set("q", next.q.trim());
  if (next.sort !== companySorts(query.personal)[0].value) params.set("sort", next.sort);
  if (next.country) params.set("country", next.country);
  const value = params.toString();
  return "/companies" + (value ? "?" + value : "");
}

/**
 * A signed-in student's view of one company, from their recommendations (expired postings left out):
 * the best score among its roles (null: no score to show), its open roles, and how many of those the
 * student is confirmed not eligible for.
 */
export type CompanyMatch = { best: number | null; roles: number; notEligible: number };

const folded = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Companies whose name contains the search (case and accents ignored) and that hire in the country, in the
 * chosen order. "match" ranks by best score (unscored last), then open roles.
 */
export function filterCompanies(companies: readonly Company[], { q, sort, country }: Pick<CompanyQuery, "q" | "sort" | "country">, matches: ReadonlyMap<string, CompanyMatch> = new Map()): Company[] {
  const wanted = folded(q.trim());
  const list = companies.filter((company) => (!wanted || folded(company.name).includes(wanted)) && (!country || company.countries.includes(country)));
  if (sort === "match") {
    const score = (company: Company) => matches.get(company.key)?.best ?? -1;
    const roles = (company: Company) => matches.get(company.key)?.roles ?? company.roles;
    return list.sort((a, b) => score(b) - score(a) || roles(b) - roles(a) || a.name.localeCompare(b.name, "en"));
  }
  if (sort === "name") return list.sort((a, b) => a.name.localeCompare(b.name, "en"));
  if (sort === "recent") return list.sort((a, b) => time(b.latestPostedAt) - time(a.latestPostedAt) || a.name.localeCompare(b.name, "en"));
  return list.sort((a, b) => b.roles - a.roles || a.name.localeCompare(b.name, "en"));
}

/** "All countries", then every country with the number of companies hiring there (most first); a pill clears itself when selected. */
export function companyCountryPills(companies: readonly Company[], query: CompanyQuery): FilterPill[] {
  const counts = new Map<string, number>();
  for (const company of companies) for (const code of company.countries) counts.set(code, (counts.get(code) ?? 0) + 1);
  if (query.country && !counts.has(query.country)) counts.set(query.country, 0);
  return [
    { key: "all", label: "All countries", n: companies.length, href: companiesHref(query, { country: "" }), current: !query.country },
    ...[...counts].sort(([a, x], [b, y]) => y - x || countryName(a).localeCompare(countryName(b), "en"))
      .map(([code, n]) => ({ key: code, label: countryName(code), n, href: companiesHref(query, { country: query.country === code ? "" : code }), current: query.country === code, flag: code })),
  ];
}

/** "Munich, London +2 more"; country names when no city is known. */
export function companyPlaces(company: Pick<Company, "cities" | "countries">, shown = 2) {
  const places = company.cities.length ? company.cities : company.countries.map(countryName);
  if (!places.length) return "Location not specified";
  return places.slice(0, shown).join(", ") + (places.length > shown ? ` +${places.length - shown} more` : "");
}

/** The profile's Latest posting figure: "Today", "Yesterday", "3 days ago"… or "Not stated". */
export function latestPostingLabel(value: string | null, now = Date.now()) {
  const label = postedLabel(value, now);
  if (!label) return "Not stated";
  const short = label.replace(/^Posted /, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
}
