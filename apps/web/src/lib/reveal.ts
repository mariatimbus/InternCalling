/**
 * One-time staggered reveal for a group of cards (the landing steps and opportunity grid). Content is visible by
 * default: only when IntersectionObserver exists, motion is allowed and the group starts below the viewport does
 * it get `data-reveal="pending"` (cards hidden by CSS), switching to "shown" (staggered rise) when it scrolls in.
 * Without JavaScript, without the observer, with reduced motion or when already on screen, nothing changes.
 */
export const REVEAL_STAGGER_MS = 90;

export function revealOnScroll(element: HTMLElement): (() => void) | undefined {
  if (typeof IntersectionObserver === "undefined" || typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (element.getBoundingClientRect().top < window.innerHeight) return;
  element.dataset.reveal = "pending";
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    element.dataset.reveal = "shown";
    observer.disconnect();
  }, { threshold: 0.15 });
  observer.observe(element);
  return () => {
    observer.disconnect();
    // Never leave content hidden.
    if (element.dataset.reveal === "pending") delete element.dataset.reveal;
  };
}
