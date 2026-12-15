import type { Opportunity } from "./api/types";

/** Where each country's bubble sits on public/maps/europe-dots.svg, in percent of the map's width and height. */
export type MapPosition = { code: string; name: string; x: number; y: number };
export const MAP_POSITIONS: readonly MapPosition[] = [
  { code: "DE", name: "Germany", x: 50.7, y: 40.7 },
  { code: "FR", name: "France", x: 32.7, y: 57.0 },
  { code: "GB", name: "United Kingdom", x: 23.2, y: 33.3 },
  { code: "NL", name: "Netherlands", x: 40.0, y: 35.3 },
  { code: "CH", name: "Switzerland", x: 45.9, y: 56.3 },
  { code: "IE", name: "Ireland", x: 9.1, y: 32.6 },
  { code: "ES", name: "Spain", x: 18.9, y: 80.3 },
  { code: "BE", name: "Belgium", x: 37.0, y: 42.6 },
  { code: "RO", name: "Romania", x: 83.9, y: 60.0 },
  { code: "RS", name: "Serbia", x: 74.5, y: 66.6 },
  { code: "FI", name: "Finland", x: 85.2, y: 6.5 },
  { code: "IT", name: "Italy", x: 55.9, y: 71.1 },
  { code: "PL", name: "Poland", x: 71.4, y: 36.6 },
  { code: "DK", name: "Denmark", x: 48.4, y: 22.2 },
  { code: "SE", name: "Sweden", x: 62.5, y: 9.3 },
  { code: "AT", name: "Austria", x: 59.8, y: 53.3 },
  { code: "PT", name: "Portugal", x: 8.9, y: 82.9 },
];

/** The automatic tour visits this many of the largest countries. */
export const MAP_TOUR_SIZE = 5;
export const MAP_TOUR_INTERVAL_MS = 3000;
/** Bubbles right of this point open their card on the left so it stays on the map. */
export const MAP_CARD_FLIP_X = 58;

export type LatestPosting = { title: string; where: string };
export type MapCountry = {
  code: string; name: string; inName: string; n: number; x: number; y: number;
  size: number; fontSize: number; href: string; label: string; latest: LatestPosting | null;
};

export function bubbleSize(n: number) {
  return Math.round(22 + Math.sqrt(n) * 6);
}

/** Map width the bubble pixel sizes are designed for: the desktop map column from 1280px. */
export const MAP_DESIGN_WIDTH = 640;
/** Below 1024px the map is at most this wide, which keeps it about 305px tall (aspect 760 / 726). */
export const COMPACT_MAP_MAX_WIDTH = 320;
/** Smallest touch target a compact bubble needs to stay a link (WCAG 2.5.5). */
export const MIN_TOUCH_TARGET = 44;
/** Bubble size on the compact map at its widest: sizes scale with the map width. */
export function compactBubbleSize(size: number) {
  return size * COMPACT_MAP_MAX_WIDTH / MAP_DESIGN_WIDTH;
}
/** On the compact map a bubble stays a link only if it is a 44×44px target even at the widest compact map. */
export function compactBubbleIsLink(size: number) {
  return compactBubbleSize(size) >= MIN_TOUCH_TARGET;
}
/** Compact bubbles below this size (at the widest compact map) leave their number out: it would not be legible. */
export const COMPACT_NUMBER_MIN_SIZE = 24;

export function bubbleFontSize(size: number) {
  return size < 36 ? 11 : size < 50 ? 13 : 16;
}

export function countryHref(code: string) {
  return "/explore?country=" + encodeURIComponent(code);
}

const inNames: Record<string, string> = { GB: "the UK", NL: "the Netherlands" };
/** The name as it reads after "in": "See all 33 in the UK". */
export function countryInName(code: string, name: string) {
  return inNames[code] ?? name;
}

export function openOpportunitiesLabel(name: string, n: number) {
  return `${name}, ${n} open ${n === 1 ? "opportunity" : "opportunities"}`;
}

const positive = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

/** Countries with at least one active posting, from the public counts (the same set as the pills). */
export function countryCount(countries: Record<string, number> | null | undefined) {
  return buildCountryPills(countries).length;
}

/** First (newest) posting per country from a newest-first catalog page. */
export function latestPostingByCountry(items: readonly Pick<Opportunity, "title" | "organization" | "city" | "country">[]) {
  const latest: Record<string, LatestPosting> = {};
  for (const item of items) {
    const code = item.country?.trim().toUpperCase();
    if (!code || latest[code]) continue;
    latest[code] = { title: item.title, where: [item.organization?.trim(), item.city?.trim()].filter(Boolean).join(" · ") };
  }
  return latest;
}

/** Bubbles for countries that have both a map position and open postings, largest first. */
export function buildMapCountries(countries: Record<string, number> | null | undefined, latest: Record<string, LatestPosting> = {}): MapCountry[] {
  return MAP_POSITIONS.flatMap(({ code, name, x, y }) => {
    const n = countries?.[code];
    if (!positive(n)) return [];
    const size = bubbleSize(n);
    return [{ code, name, inName: countryInName(code, name), n, x, y, size, fontSize: bubbleFontSize(size),
      href: countryHref(code), label: openOpportunitiesLabel(name, n), latest: latest[code] ?? null }];
  }).sort((a, b) => b.n - a.n);
}

export type CountryPill = { code: string; name: string; n: number; href: string; label: string };

/** English country name: the map's own name when it has one, otherwise the Intl region name (or the code). */
export function countryName(code: string) {
  const mapped = MAP_POSITIONS.find((position) => position.code === code);
  if (mapped) return mapped.name;
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; }
}

/** Every country with open postings (mapped or not), most postings first: the list that matches the Countries figure. */
export function buildCountryPills(countries: Record<string, number> | null | undefined): CountryPill[] {
  return Object.entries(countries ?? {}).flatMap(([raw, n]) => {
    const code = raw.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || !positive(n)) return [];
    const name = countryName(code);
    return [{ code, name, n, href: countryHref(code), label: openOpportunitiesLabel(name, n) }];
  }).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "en"));
}

/** Codes the automatic tour visits: the largest countries, in descending order. */
export function tourCodes(countries: readonly Pick<MapCountry, "code" | "n">[]) {
  return [...countries].sort((a, b) => b.n - a.n).slice(0, MAP_TOUR_SIZE).map(({ code }) => code);
}

/** Position of the floating card beside a bubble: to its right, or to its left past MAP_CARD_FLIP_X. */
export function cardPlacement({ x, y, size }: Pick<MapCountry, "x" | "y" | "size">) {
  const offset = size / 2 + 14;
  return {
    left: `${x}%`, top: `${y}%`,
    transform: x > MAP_CARD_FLIP_X ? `translate(calc(-100% - ${offset}px), -50%)` : `translate(${offset}px, -50%)`,
  };
}
