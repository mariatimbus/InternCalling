import type { Opportunity } from "./api/types";
import { countryName } from "./landing-map";

/**
 * Countries with a local flag in public/flags/ (4×3 SVGs from flag-icons, MIT, see public/flags/LICENSE):
 * the countries in the catalog. A country missing here keeps the location pin; to add one, copy its
 * flags/4x3/<code>.svg from flag-icons and add the code.
 */
export const FLAG_CODES = ["AT", "BE", "CH", "DE", "DK", "ES", "FI", "FR", "GB", "IE", "IT", "NL", "PL", "PT", "RO", "RS", "SE"] as const;

/** The flag for an ISO code (any case), or null when there is no local flag. */
export function flagCode(code: string | null | undefined): string | null {
  const upper = code?.trim().toUpperCase() ?? "";
  return (FLAG_CODES as readonly string[]).includes(upper) ? upper : null;
}

export type PlaceFields = Partial<Pick<Opportunity, "location" | "city" | "country" | "is_remote">>;

/**
 * How a posting's location reads everywhere it is shown: "Leiden, Netherlands" from the city and the ISO
 * country, with the country in English (the raw text may be "Leiden, Zuid-Holland, Nederland"), plus
 * "Remote" for a remote posting. Without city and country, the raw location text; without that, `fallback`.
 */
export function locationLabel(place: PlaceFields, fallback = "Location not specified"): string {
  const city = place.city?.trim();
  const code = place.country?.trim().toUpperCase();
  const country = code && /^[A-Z]{2}$/.test(code) ? countryName(code) : "";
  const parts = [city, country].filter(Boolean) as string[];
  if (!parts.length) return place.location?.trim() || fallback;
  return [...parts, ...(place.is_remote ? ["Remote"] : [])].join(", ");
}

/** The flag shown in place of the pin, or null (no country, no local flag, or a remote-only posting with no city). */
export function locationFlag(place: PlaceFields): string | null {
  if (place.is_remote && !place.city?.trim()) return null;
  return flagCode(place.country);
}
