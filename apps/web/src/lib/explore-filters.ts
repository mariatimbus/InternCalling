import type { OpportunityCounts } from "./api/types";
import { countryCount, countryName } from "./landing-map";
import { opportunityTypeLabel, opportunityTypes } from "./opportunities";

/** The public catalog's orders (the API's `sort`), default first. Sorting is not a filter: every filter link keeps it. */
export const exploreSorts = [
  { value: "recent", label: "Newest first" }, { value: "deadline", label: "Deadline soonest" }, { value: "company", label: "Company A–Z" },
] as const;
export type ExploreSort = (typeof exploreSorts)[number]["value"];

/** The public catalog's filters and order, as /explore reads them from ?q, type, country, remote and sort. */
export type ExploreFilters = { search: string; type: string; country: string; remote: boolean; sort: ExploreSort };
export type ExploreQuery = Record<string, string | string[] | undefined>;

export const POPULAR_COUNTRY_COUNT = 5;

export function readExploreFilters(query: ExploreQuery): ExploreFilters & { page: number } {
  const search = typeof query.q === "string" ? query.q.slice(0, 200) : "";
  const type = typeof query.type === "string" && opportunityTypes.some((value) => value === query.type) ? query.type : "";
  const country = typeof query.country === "string" && /^[A-Z]{2}$/.test(query.country) ? query.country : "";
  const remote = query.remote === "1";
  const sort = exploreSorts.find(({ value }) => value === query.sort)?.value ?? "recent";
  const page = typeof query.page === "string" && /^\d+$/.test(query.page) ? Math.min(10000, Math.max(1, Number(query.page))) : 1;
  return { search, type, country, remote, sort, page };
}

/** /explore with these filters and order (and no page: any change starts again from the first results). The default order is left out. */
export function exploreHref({ search, type, country, remote, sort }: ExploreFilters, change: Partial<ExploreFilters> = {}) {
  const next = { search, type, country, remote, sort, ...change };
  const params = new URLSearchParams();
  if (next.search.trim()) params.set("q", next.search);
  if (next.type) params.set("type", next.type);
  if (next.country) params.set("country", next.country);
  if (next.remote) params.set("remote", "1");
  if (next.sort && next.sort !== "recent") params.set("sort", next.sort);
  const value = params.toString();
  return value ? "/explore?" + value : "/explore";
}

/** "Clear all": every filter removed, the chosen order kept. */
export const clearFiltersHref = (filters: ExploreFilters) => exploreHref(filters, { search: "", type: "", country: "", remote: false });

/** `flag`: the ISO code of a country pill, shown as its flag before the label. */
export type FilterPill = { key: string; label: string; n: number | null; href: string; current: boolean; flag?: string };

/** "All" and every type with postings (the selected one stays, so the panel is honest); a selected pill clears its filter. */
export function typePills(filters: ExploreFilters, counts: OpportunityCounts | null): FilterPill[] {
  const shown = counts ? opportunityTypes.filter((value) => (counts.types[value] ?? 0) > 0 || value === filters.type) : opportunityTypes;
  const total = counts ? Object.values(counts.types).reduce((sum, n) => sum + n, 0) : null;
  return [
    { key: "all", label: "All", n: total, href: exploreHref(filters, { type: "" }), current: !filters.type },
    ...shown.map((value) => ({ key: value, label: opportunityTypeLabel(value), n: counts ? counts.types[value] ?? 0 : null,
      href: exploreHref(filters, { type: filters.type === value ? "" : value }), current: filters.type === value })),
  ];
}

export function remotePill(filters: ExploreFilters, counts: OpportunityCounts | null): FilterPill {
  return { key: "remote", label: "Remote only", n: counts?.remote ?? null, href: exploreHref(filters, { remote: !filters.remote }), current: filters.remote };
}

/** The countries with the most postings; each pill sets ?country, or clears it when already selected. */
export function popularCountryPills(filters: ExploreFilters, counts: OpportunityCounts | null): FilterPill[] {
  return Object.entries(counts?.countries ?? {}).filter(([, n]) => n > 0)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, POPULAR_COUNTRY_COUNT)
    .map(([code, n]) => ({ key: code, label: countryName(code), n, href: exploreHref(filters, { country: filters.country === code ? "" : code }), current: filters.country === code, flag: code }));
}

export type CountryOption = { code: string; total: number; name: string };

/**
 * Every country with postings (`countries` from /opportunities/counts), by English name, for a country select;
 * a selected country without postings stays listed with 0. Shared by Explore and the Jobs filters.
 */
export function countryChoices(countries: Record<string, number> | null | undefined, selected = ""): CountryOption[] {
  const options = Object.entries(countries ?? {}).filter(([, n]) => n > 0).map(([code, total]) => ({ code, total, name: countryName(code) }));
  if (selected && !options.some(({ code }) => code === selected)) options.push({ code: selected, total: 0, name: countryName(selected) });
  return options.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** Every country with postings, by name, for the select; a selected country without postings stays listed. */
export function countryOptions(filters: ExploreFilters, counts: OpportunityCounts | null) {
  return countryChoices(counts?.countries, filters.country);
}

export type ActiveFilter = { key: keyof ExploreFilters; label: string; href: string };

/** One removable tag per active filter; each link drops only that parameter. */
export function activeFilters(filters: ExploreFilters): ActiveFilter[] {
  const active: ActiveFilter[] = [];
  if (filters.search.trim()) active.push({ key: "search", label: `“${filters.search.trim()}”`, href: exploreHref(filters, { search: "" }) });
  if (filters.type) active.push({ key: "type", label: opportunityTypeLabel(filters.type), href: exploreHref(filters, { type: "" }) });
  if (filters.country) active.push({ key: "country", label: countryName(filters.country), href: exploreHref(filters, { country: "" }) });
  if (filters.remote) active.push({ key: "remote", label: "Remote only", href: exploreHref(filters, { remote: false }) });
  return active;
}

/** The count on the mobile Filters button: type and remote. The country is in the search bar, so it is not counted. */
export const sheetFilterCount = ({ type, remote }: ExploreFilters) => (type ? 1 : 0) + (remote ? 1 : 0);

/** "255 open roles in 17 countries" from the counts endpoint; null when counts are unavailable. */
export function catalogSummary(counts: OpportunityCounts | null) {
  if (!counts) return null;
  const total = Object.values(counts.types).reduce((sum, n) => sum + n, 0);
  const countries = countryCount(counts.countries);
  return { total, countries };
}
