import "server-only";
import { cache } from "react";
import { readCatalog } from "./companies";
import { buildLocationSuggestions } from "./location";

/**
 * Cities and countries for the Jobs Location filter, from the same catalog read as the company directory
 * (each page kept for an hour by the Data Cache, so no extra traffic per visit and none per keystroke).
 * Only postings of the page's type that have not expired count, as on /opportunities/recommended.
 * TODO(api): drop once /opportunities/recommended accepts a `country` parameter (the filter becomes a country select).
 */
export const getCatalogLocations = cache(async (type: string, now = Date.now()) => {
  const { items } = await readCatalog();
  return buildLocationSuggestions(items.filter((item) => item.opportunity_type === type && (!item.deadline || Date.parse(item.deadline) >= now)));
});
