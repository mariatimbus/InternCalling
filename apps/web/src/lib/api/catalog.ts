import "server-only";
import { createApiClient } from "./client";
import type { OpportunityCounts, OpportunityPage } from "./types";
import { getApiBaseUrl } from "@/lib/auth/server-config";

/** Active postings per type and country, for filters that never offer an empty choice. */
export async function getPublicCounts() {
  const api = createApiClient({ baseUrl: getApiBaseUrl(), getAccessToken: async () => null });
  return api.request<OpportunityCounts>("/api/v1/opportunities/counts", { authentication: "none" });
}

/** Public reads use the same API transport without attaching a user's access token. */
export async function getPublicCatalog({ page = 1, pageSize = 12, search = "", type = "", country = "", remote = false } = {}) {
  const api = createApiClient({ baseUrl: getApiBaseUrl(), getAccessToken: async () => null });
  const params = new URLSearchParams({ is_active: "true", page: String(page), page_size: String(pageSize) });
  if (search.trim()) params.set("search", search.trim().slice(0, 200));
  if (type) params.set("opportunity_type", type);
  if (/^[A-Z]{2}$/.test(country)) params.set("country", country);
  if (remote) params.set("remote", "true");
  return api.request<OpportunityPage>(`/api/v1/opportunities?${params}`, { authentication: "none" });
}
