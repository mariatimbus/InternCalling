/** The /profile tabs, in document order: each links to the section with this id. */
export const PROFILE_SECTIONS = [
  ["profile-overview", "Overview"],
  ["profile-education", "Education"],
  ["profile-experience", "Experience"],
  ["profile-skills", "Skills"],
] as const;
export type ProfileSectionId = (typeof PROFILE_SECTIONS)[number][0];

/**
 * The element that scrolls `element`: the nearest ancestor whose overflow-y scrolls (the workspace <main>),
 * or null for the window. The observer and the height check measure against it.
 */
export function scrollContainer(element: Element | null, style: (node: Element) => Pick<CSSStyleDeclaration, "overflowY"> = getComputedStyle): HTMLElement | null {
  for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
    if (/(auto|scroll|overlay)/.test(style(node).overflowY)) return node;
  }
  return null;
}

/**
 * The tab to mark: the first section (in document order) inside the reading band under the sticky tabs.
 * When none is, between two short sections or past Skills, the previous tab stays marked.
 */
export function pickActiveSection<Id extends string>(order: readonly Id[], visible: ReadonlySet<string>, previous: Id): Id {
  return order.find((id) => visible.has(id)) ?? previous;
}

/**
 * Where the reading band starts under the tabs, in pixels: past the 1rem a clicked section keeps above it
 * (its scroll-margin-top), so the end of the previous section never counts as visible.
 */
export const READING_BAND_OFFSET = 24;

/** The reading band: from just under the tabs to 45% of the scroll area's height, as an IntersectionObserver rootMargin. */
export function readingBand(tabsHeight: number) {
  return `-${Math.ceil(tabsHeight + READING_BAND_OFFSET)}px 0px -55% 0px`;
}

/** Space kept under the sticky right column, in pixels. */
export const STICKY_BOTTOM_GAP = 24;

/**
 * Whether the right column may stick under the tabs: only when all of it fits in the scroll area's height,
 * below its sticky top and above a small gap. A taller column scrolls with the page, so nothing is ever out of reach.
 */
export function fitsSticky(columnHeight: number, availableHeight: number, top: number, gap = STICKY_BOTTOM_GAP) {
  return columnHeight > 0 && availableHeight > 0 && columnHeight + top + gap <= availableHeight;
}
