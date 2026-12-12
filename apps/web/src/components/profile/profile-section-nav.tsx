"use client";

import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type MouseEvent } from "react";
import { PROFILE_SECTIONS, atScrollEnd, endOfScrollSection, fitsSticky, inlineScrollTarget, pickActiveSection, readingBand, scrollContainer, type ProfileSectionId } from "@/lib/profile-scroll";

/** How long a click keeps its tab marked while the smooth scroll passes other sections (released earlier on scrollend). */
export const CLICK_LOCK_MS = 1000;

/**
 * The /profile tabs, stuck to the top of the scroll area (the workspace <main>, not the window) on the page
 * background with a thin line under them. The tab of the section in the reading band is marked with
 * aria-current="true", bold text and a blue underline. A click scrolls its section under the tabs (the
 * scroll area's scroll-padding-top), smoothly only when motion is allowed. Without JavaScript they stay plain anchors.
 * Below the width they need, the tabs scroll sideways. At the end of the scroll area, where the last sections cannot
 * rise into the reading band, the last section on screen is marked, or the clicked one while it is on screen.
 */
export function ProfileSectionTabs() {
  const [active, setActive] = useState<ProfileSectionId>(PROFILE_SECTIONS[0][0]);
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const locked = useRef<ProfileSectionId | null>(null);
  // The last clicked section, kept marked at the end of the scroll area while it is on screen.
  const clicked = useRef<ProfileSectionId | null>(null);
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    const element = nav.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const order = PROFILE_SECTIONS.map(([id]) => id);
    const targets = order.map((id) => document.getElementById(id)).filter((target): target is HTMLElement => !!target);
    if (!targets.length) return;
    const root = scrollContainer(element);
    const visible = new Set<string>();
    const scroller: HTMLElement | Window = root ?? window;
    const metrics = () => root ?? { scrollTop: window.scrollY, clientHeight: window.innerHeight, scrollHeight: document.documentElement.scrollHeight };
    // Sections with any part on screen under the tabs (the end of the scroll area only).
    const onScreen = () => {
      const top = (root ? root.getBoundingClientRect().top : 0) + element.getBoundingClientRect().height;
      const bottom = root ? root.getBoundingClientRect().bottom : window.innerHeight;
      return new Set(targets.filter((target) => { const box = target.getBoundingClientRect(); return box.bottom > top && box.top < bottom; }).map((target) => target.id));
    };
    const update = () => {
      if (locked.current) return;
      if (atScrollEnd(metrics())) { const shown = onScreen(); setActive((previous) => endOfScrollSection(order, shown, clicked.current, previous)); return; }
      clicked.current = null;
      setActive((previous) => pickActiveSection(order, visible, previous));
    };
    refresh.current = () => { clicked.current = locked.current ?? clicked.current; locked.current = null; update(); };
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id); else visible.delete(entry.target.id);
      }
      update();
    }, { root, rootMargin: readingBand(element.getBoundingClientRect().height) });
    for (const target of targets) observer.observe(target);
    const release = () => refresh.current();
    // Reaching the end changes no intersection in the band, so the scroll itself is watched too.
    scroller.addEventListener("scroll", update, { passive: true });
    scroller.addEventListener("scrollend", release);
    return () => { observer.disconnect(); scroller.removeEventListener("scroll", update); scroller.removeEventListener("scrollend", release); };
  }, []);

  // When the tabs do not fit, the marked one is brought into view by scrolling only the tab row sideways
  // (smoothly only when motion is allowed). Not scrollIntoView: it would also scroll <main> and could cut
  // short the smooth scroll a tab click has just started.
  useEffect(() => {
    const row = list.current;
    const link = row?.querySelector<HTMLElement>(`[href="#${active}"]`);
    if (!row || !link) return;
    const box = link.getBoundingClientRect();
    const left = inlineScrollTarget(row, { start: box.left - row.getBoundingClientRect().left + row.scrollLeft, width: box.width });
    if (left === null) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    row.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, [active]);

  function go(event: MouseEvent<HTMLAnchorElement>, id: ProfileSectionId) {
    const target = document.getElementById(id);
    if (!target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    locked.current = id;
    setActive(id);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    // Keyboard and screen reader users continue from the section, as with a native anchor.
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    history.replaceState(null, "", "#" + id);
    window.setTimeout(() => { if (locked.current === id) refresh.current(); }, CLICK_LOCK_MS);
  }

  return <nav ref={nav} aria-label="Profile sections" data-profile-tabs
    className="sticky top-0 z-10 -mx-5 my-6 border-b border-line bg-background px-5 sm:-mx-8 sm:px-8">
    <ul ref={list} className="-mb-px flex gap-x-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {PROFILE_SECTIONS.map(([id, label]) => <li key={id} className="shrink-0">
        <a href={"#" + id} aria-current={active === id ? "true" : undefined} onClick={(event) => go(event, id)}
          className={`inline-flex min-h-11 items-center border-b-2 text-sm whitespace-nowrap ${active === id ? "border-primary font-semibold text-foreground" : "border-transparent text-muted hover:text-foreground"}`}>{label}</a>
      </li>)}
    </ul>
  </nav>;
}

/**
 * The right column (Profile completion, Social links). From 1024px it sticks under the tabs, but only while
 * all of it fits in the scroll area's height (fitsSticky); a taller column, or any column below 1024px, scrolls
 * with the page. Re-measured whenever the column or the scroll area changes size (an open form, a collapsed sidebar).
 */
export function ProfileStickyAside({ children, className = "", ...props }: ComponentPropsWithoutRef<"aside">) {
  const aside = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(false);
  useEffect(() => {
    const element = aside.current;
    if (!element) return;
    const root = scrollContainer(element);
    const measure = () => setFits(fitsSticky(element.offsetHeight, root ? root.clientHeight : window.innerHeight, parseFloat(getComputedStyle(element).top) || 0));
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    if (root) observer?.observe(root);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  return <aside ref={aside} data-fits={fits ? "true" : "false"} {...props}
    className={`lg:top-[calc(var(--profile-tabs-height)+1.5rem)] lg:data-[fits=true]:sticky ${className}`}>{children}</aside>;
}
