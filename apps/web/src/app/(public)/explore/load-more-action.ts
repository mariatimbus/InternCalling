"use server";

import { catalogSorts, getPublicCatalog } from "@/lib/api/catalog";
import { opportunityTypes } from "@/lib/opportunities";

export async function loadExplorePage(filters: { search?: string; type?: string; country?: string; remote?: boolean; sort?: string }, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > 10000) throw new Error("Invalid page");
  const search = typeof filters?.search === "string" ? filters.search.slice(0, 200) : "";
  const type = opportunityTypes.some((value) => value === filters?.type) ? filters.type! : "";
  const country = typeof filters?.country === "string" && /^[A-Z]{2}$/.test(filters.country) ? filters.country : "";
  const sort = catalogSorts.find((value) => value === filters?.sort) ?? "recent";
  return getPublicCatalog({ search, type, country, remote: filters?.remote === true, sort, page });
}
