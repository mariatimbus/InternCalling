import "server-only";
import { createApiClient } from "./client";
import type { OpportunityCounts, OpportunityPage, OrganizationSummary } from "./types";
import { getApiBaseUrl } from "@/lib/auth/server-config";

/** Active postings per type and country, for filters that never offer an empty choice. */
export async function getPublicCounts() {
  const api = createApiClient({ baseUrl: getApiBaseUrl(), getAccessToken: async () => null });
  return api.request<OpportunityCounts>("/api/v1/opportunities/counts", { authentication: "none" });
}

/** Every employer with active postings, most open roles first (the company directory). */
export async function getPublicOrganizations() {
  const api = createApiClient({ baseUrl: getApiBaseUrl(), getAccessToken: async () => null });
  return api.request<OrganizationSummary[]>("/api/v1/opportunities/organizations", { authentication: "none" });
}

/** The public catalog's orders; `recent` (newest first) is the API's default. */
export const catalogSorts = ["recent", "deadline", "company"] as const;
export type CatalogSort = (typeof catalogSorts)[number];

/**
 * Public reads use the same API transport without attaching a user's access token. `organization` is one
 * employer exactly (trim and case-insensitive on the API), not a substring.
 */
export async function getPublicCatalog({ page = 1, pageSize = 12, search = "", type = "", country = "", remote = false, organization = "", sort = "recent" as CatalogSort } = {}) {
  const api = createApiClient({ baseUrl: getApiBaseUrl(), getAccessToken: async () => null });
  const params = new URLSearchParams({ is_active: "true", page: String(page), page_size: String(pageSize) });
  if (search.trim()) params.set("search", search.trim().slice(0, 200));
  if (type) params.set("opportunity_type", type);
  if (/^[A-Z]{2}$/.test(country)) params.set("country", country);
  if (remote) params.set("remote", "true");
  if (organization.trim()) params.set("organization", organization.trim().slice(0, 255));
  if (sort !== "recent" && catalogSorts.includes(sort)) params.set("sort", sort);
  return api.request<OpportunityPage>(`/api/v1/opportunities?${params}`, { authentication: "none" });
}
