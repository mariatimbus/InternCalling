import "server-only";
import type { ApiClient } from "./api/client";
import type { Recommendation, RecommendationPage } from "./api/types";
import type { CompanyMatch } from "./companies";
import { companyKey } from "./company-slug";

/*
 * TEMPORARY: for a signed-in student, /companies scores companies from the existing recommendations endpoint.
 * TODO(api): replace with a per-company match summary (or an `organization` filter on
 * /api/v1/opportunities/recommended) once the API offers one; never send one request per company.
 */

/** The API's MAX_PAGE_SIZE for /api/v1/opportunities/recommended. */
export const RECOMMENDATION_PAGE_SIZE = 100;
/** At most this many recommendation pages per page view, across every opportunity type. */
export const MAX_RECOMMENDATION_PAGES = 10;

/**
 * The student's recommendations for these opportunity types, include_ineligible=true (every active posting,
 * ineligible ones scored too), read 100 at a time. The endpoint ranks one type per request, so each type's
 * first page is read, then its further pages while the shared MAX_RECOMMENDATION_PAGES budget lasts.
 * `search` narrows every request (the company name on a company page).
 */
export async function readRecommendations(api: ApiClient, types: readonly string[], search = "") {
  const fetchPage = (type: string, page: number) => {
    const params = new URLSearchParams({ opportunity_type: type, is_active: "true", include_ineligible: "true", page: String(page), page_size: String(RECOMMENDATION_PAGE_SIZE) });
    if (search.trim()) params.set("search", search.trim().slice(0, 200));
    return api.request<RecommendationPage>("/api/v1/opportunities/recommended?" + params);
  };
  const unique = [...new Set(types)];
  const wanted = unique.slice(0, MAX_RECOMMENDATION_PAGES);
  const firsts = await Promise.all(wanted.map((type) => fetchPage(type, 1)));
  let budget = MAX_RECOMMENDATION_PAGES - firsts.length;
  let truncated = unique.length > wanted.length;
  const more: Promise<RecommendationPage>[] = [];
  firsts.forEach((first, index) => {
    const pages = Math.ceil(first.total / RECOMMENDATION_PAGE_SIZE);
    for (let page = 2; page <= pages; page++) {
      if (budget <= 0) { truncated = true; break; }
      budget--;
      more.push(fetchPage(wanted[index], page));
    }
  });
  const seen = new Set<string>();
  const items = [...firsts, ...await Promise.all(more)].flatMap((page) => page.items)
    .filter((item) => !seen.has(item.opportunity.id) && !!seen.add(item.opportunity.id));
  return { items, truncated };
}

/** Most postings are not plainly "eligible" (review, possibly_eligible, unknown), so only a confirmed mismatch is counted. */
const notEligible = (item: Recommendation) => (item.eligibility?.status ?? item.match?.eligibility) === "not_eligible";

/** Best score, open roles and not-eligible roles per company key (organization, trim and case-insensitive), from one read. */
export function companyMatches(items: readonly Recommendation[]): Map<string, CompanyMatch> {
  const matches = new Map<string, CompanyMatch>();
  for (const item of items) {
    const key = companyKey(item.opportunity.organization);
    if (!key) continue;
    const current = matches.get(key) ?? { best: null, roles: 0, notEligible: 0 };
    const score = Number.isFinite(item.match?.score) ? item.match.score : null;
    matches.set(key, { best: score === null ? current.best : Math.max(current.best ?? 0, score), roles: current.roles + 1, notEligible: current.notEligible + (notEligible(item) ? 1 : 0) });
  }
  return matches;
}

/** The recommendations whose organization equals this company's (trim and case-insensitive), best match first. */
export function companyRecommendations(items: readonly Recommendation[], key: string): Recommendation[] {
  return items.filter((item) => companyKey(item.opportunity.organization) === key)
    .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0));
}

/** Matching reads the profile's skills (from the CV): without any, scores would mislead, so pages say "No match score yet". */
export const hasMatchProfile = (skills: readonly unknown[] | null) => !!skills && skills.length > 0;
