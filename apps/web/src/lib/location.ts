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

export type LocationSuggestion = {
  /** What the student reads: "The Hague, Netherlands" or "Netherlands". */
  label: string;
  /**
   * What is sent as ?location=: text that appears in the postings' raw location, because the API filters
   * with location ILIKE '%value%' (apps/api, _apply_filters). "Den Haag", not "The Hague".
   */
  value: string;
  kind: "city" | "country";
  /** Postings in the catalog whose raw location contains `value`: what the filter returns before the other filters. */
  n: number;
  /** Other spellings met in the raw text ("Köln" for Cologne), matched when typing. */
  aliases: string[];
};

const NOT_A_PLACE = /^(remote|home ?office|anywhere|hybrid)$/i;

/** Case- and accent-insensitive, for matching what the student types. */
export const foldText = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Cities and countries that really occur in the catalog, built once from postings already loaded. For each
 * place, the value sent is the candidate spelling (English name or a raw-text segment) that the most of its
 * own postings contain, so a filter always returns them; places whose value matches nothing are left out.
 */
export function buildLocationSuggestions(items: readonly PlaceFields[]): LocationSuggestion[] {
  const texts = items.map((item) => item.location?.toLowerCase() ?? "");
  const count = (value: string) => texts.reduce((n, text) => n + Number(text.includes(value.toLowerCase())), 0);
  const segments = (item: PlaceFields) => (item.location ?? "").split(",").map((part) => part.replace(/\(.*?\)/g, "").trim()).filter((part) => part && !NOT_A_PLACE.test(part));
  const groups = new Map<string, { label: string; kind: LocationSuggestion["kind"]; items: PlaceFields[]; candidates: Set<string> }>();
  const add = (key: string, label: string, kind: LocationSuggestion["kind"], item: PlaceFields, candidates: string[]) => {
    const group = groups.get(key) ?? { label, kind, items: [], candidates: new Set<string>() };
    group.items.push(item);
    for (const candidate of candidates) if (candidate) group.candidates.add(candidate);
    groups.set(key, group);
  };
  for (const item of items) {
    const code = item.country?.trim().toUpperCase();
    const country = code && /^[A-Z]{2}$/.test(code) ? countryName(code) : "";
    const parts = segments(item);
    // A country's own spelling is the last of several segments ("…, Nederland"); never a lone city or a code such as "FR", which "Frankfurt" contains too.
    const last = parts.length > 1 && !/^[A-Z]{2}$/i.test(parts.at(-1)!) ? parts.at(-1)! : "";
    if (country) add("country:" + code, country, "country", item, [country, last]);
    const city = item.city?.trim();
    if (city && !NOT_A_PLACE.test(city)) add("city:" + city.toLowerCase() + ":" + (code ?? ""), [city, country].filter(Boolean).join(", "), "city", item, [city, parts[0] ?? ""]);
  }
  const byValue = new Map<string, LocationSuggestion>();
  for (const { label, kind, items: own, candidates } of groups.values()) {
    const coverage = (value: string) => own.filter((item) => item.location?.toLowerCase().includes(value.toLowerCase())).length;
    const [value, ...others] = [...candidates].sort((a, b) => coverage(b) - coverage(a));
    const n = value ? count(value) : 0;
    if (!value || n === 0) continue;
    const key = kind + ":" + value.toLowerCase();
    const existing = byValue.get(key);
    // Two groups sending the same value ("Munich" with and without a country) keep the label that names the country.
    if (!existing || label.length > existing.label.length) byValue.set(key, { label, value, kind, n, aliases: others });
  }
  return [...byValue.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "en"));
}

/** At most this many suggestions are listed at once. */
export const MAX_LOCATION_SUGGESTIONS = 8;

/** Suggestions for what has been typed: words starting with it first, then containing it; countries before cities on a tie. Empty input lists the largest countries. */
export function matchLocationSuggestions(suggestions: readonly LocationSuggestion[], typed: string): LocationSuggestion[] {
  const term = foldText(typed.trim());
  if (!term) return suggestions.filter(({ kind }) => kind === "country").slice(0, MAX_LOCATION_SUGGESTIONS);
  return suggestions.flatMap((suggestion) => {
    const names = [suggestion.label, suggestion.value, ...suggestion.aliases].map(foldText);
    const rank = names.some((name) => name.split(/[\s,()-]+/).some((word) => word.startsWith(term)) || name.startsWith(term)) ? 0 : names.some((name) => name.includes(term)) ? 1 : 2;
    return rank < 2 ? [{ suggestion, rank }] : [];
  }).sort((a, b) => a.rank - b.rank || Number(a.suggestion.kind === "city") - Number(b.suggestion.kind === "city") || b.suggestion.n - a.suggestion.n)
    .slice(0, MAX_LOCATION_SUGGESTIONS).map(({ suggestion }) => suggestion);
}

/** The value to send for what the field shows: a suggestion's label maps to its value; anything else is sent as typed. */
export function locationValue(suggestions: readonly LocationSuggestion[], text: string): string {
  const typed = foldText(text.trim());
  return suggestions.find((suggestion) => foldText(suggestion.label) === typed)?.value ?? text.trim();
}

/** The label to show for a value sent earlier (the applied chip, the field when Filters opens); the value itself when unknown. */
export function locationText(suggestions: readonly LocationSuggestion[], value: string): string {
  return suggestions.find((suggestion) => suggestion.value.toLowerCase() === value.trim().toLowerCase())?.label ?? value;
}
