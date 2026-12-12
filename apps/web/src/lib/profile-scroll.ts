/**
 * Every /profile section, in page order, with its stable id and tab label. The single source for the tabs,
 * the observer that marks the active tab, and the section groups ProfileHub renders (a typed record keyed by
 * these ids), so a section added here without content, or rendered without an entry here, fails the typecheck.
 */
export const PROFILE_SECTIONS = [
  ["profile-overview", "Overview"],
  ["profile-education", "Education"],
  ["profile-experience", "Experience"],
  ["profile-skills", "Skills"],
  ["profile-projects", "Projects"],
  ["profile-certificates", "Certificates"],
  ["profile-honours", "Honours & Awards"],
  ["profile-languages", "Languages"],
  ["profile-publications", "Publications"],
] as const;
export type ProfileSectionId = (typeof PROFILE_SECTIONS)[number][0];

/** Sections that ProfileEditor renders itself (its own <section id>); every other section is a group in ProfileHub. */
export const EDITOR_SECTIONS = ["profile-overview", "profile-education"] as const;
export type ProfileGroupId = Exclude<ProfileSectionId, (typeof EDITOR_SECTIONS)[number]>;
export const PROFILE_GROUPS = PROFILE_SECTIONS.map(([id]) => id)
  .filter((id): id is ProfileGroupId => !(EDITOR_SECTIONS as readonly string[]).includes(id));

/**
 * Where the tab row should scroll so the active tab is fully visible (keeping `padding` beside it), or null when
 * it already is. Horizontal only: `start` is the tab's left edge inside the row's scrolled content.
 */
export function inlineScrollTarget(row: { scrollLeft: number; clientWidth: number }, tab: { start: number; width: number }, padding = 16): number | null {
  const target = tab.start - padding < row.scrollLeft ? Math.max(0, tab.start - padding)
    : tab.start + tab.width + padding > row.scrollLeft + row.clientWidth ? tab.start + tab.width + padding - row.clientWidth
    : row.scrollLeft;
  return Math.abs(target - row.scrollLeft) < 1 ? null : target;
}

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

/** Whether the scroll area has been scrolled to its end (within a pixel of rounding). A page that does not scroll never is. */
export function atScrollEnd({ scrollTop, clientHeight, scrollHeight }: { scrollTop: number; clientHeight: number; scrollHeight: number }) {
  return scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1;
}

/**
 * The tab to mark once the scroll area is at its end, where the last sections can never rise into the reading band.
 * A clicked section that is still on screen stays marked; otherwise the last section visible under the tabs is.
 */
export function endOfScrollSection<Id extends string>(order: readonly Id[], onScreen: ReadonlySet<string>, clicked: Id | null, previous: Id): Id {
  if (clicked && onScreen.has(clicked)) return clicked;
  return order.findLast((id) => onScreen.has(id)) ?? previous;
}

/**
 * Where the reading band starts under the tabs, in pixels: past the 1rem a clicked section keeps above it
 * (the scroll area's scroll-padding-top), so the end of the previous section never counts as visible.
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
