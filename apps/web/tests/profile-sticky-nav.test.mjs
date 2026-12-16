import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    assert.ok(name in dependencies, "unexpected import " + name);
    return dependencies[name];
  }, exports);
  return exports;
}

const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = (tree) => tree?.props ? [tree, ...[tree.props.children].flat(Infinity).flatMap(nodes)] : [];
const text = (tree) => [tree].flat(Infinity).map((node) => typeof node === "string" ? node : node?.props ? text(node.props.children) : "").join("");
const classes = (node) => node.props.className.split(/\s+/);
const scroll = await load("../src/lib/profile-scroll.ts");
const contact = await load("../src/lib/profile-contact.ts");

/** React stand-in: state and refs keep their slots between renders, effects are collected to run by hand. */
function hooks() {
  const states = [], refs = [];
  let effects = [], cursor = 0, refCursor = 0;
  return {
    react: {
      useState(initial) { const slot = cursor++; if (!(slot in states)) states[slot] = initial; return [states[slot], (next) => { states[slot] = typeof next === "function" ? next(states[slot]) : next; }]; },
      useRef(initial) { const slot = refCursor++; return refs[slot] ??= { current: initial }; },
      useEffect(effect) { effects.push(effect); },
    },
    render(component, props = {}) { cursor = 0; refCursor = 0; effects = []; return component(props); },
    run() { return effects.map((effect) => effect()); },
  };
}

/** A browser stand-in: <main> scrolls (overflow-y: auto), the window does not. */
function browser({ reduce = false } = {}) {
  const main = { overflowY: "auto", clientHeight: 800, scrollTop: 0, scrollHeight: 800, getBoundingClientRect() { return { top: 0, bottom: this.clientHeight }; }, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, removeEventListener(type) { delete this.listeners[type]; } };
  const page = { overflowY: "visible", parentElement: main };
  const sections = Object.fromEntries(scroll.PROFILE_SECTIONS.map(([id]) => [id, { id, attributes: {}, scrolled: null, focused: null, box: { top: -1000, bottom: -900 }, getBoundingClientRect() { return this.box; },
    scrollIntoView(options) { this.scrolled = options; }, hasAttribute(name) { return name in this.attributes; }, setAttribute(name, value) { this.attributes[name] = value; }, focus(options) { this.focused = options; } }]));
  const observers = [];
  const resizers = [];
  const timers = [];
  const saved = {};
  const globals = {
    document: { getElementById: (id) => sections[id] ?? null },
    getComputedStyle: (node) => ({ overflowY: node.overflowY ?? "visible", top: node.top ?? "auto" }),
    IntersectionObserver: class { constructor(callback, options) { this.callback = callback; this.options = options; this.targets = []; observers.push(this); } observe(target) { this.targets.push(target); } disconnect() { this.disconnected = true; } },
    ResizeObserver: class { constructor(callback) { this.callback = callback; this.targets = []; resizers.push(this); } observe(target) { this.targets.push(target); } disconnect() { this.disconnected = true; } },
    history: { replaceState: (_state, _title, url) => { globals.history.url = url; } },
    window: { matchMedia: (query) => ({ matches: reduce && query.includes("reduce") }), setTimeout: (fn) => timers.push(fn), innerHeight: 900, addEventListener() {}, removeEventListener() {} },
  };
  for (const [name, value] of Object.entries(globals)) { saved[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); }
  return { main, page, sections, observers, resizers, timers, history: globals.history,
    restore() { for (const [name, descriptor] of Object.entries(saved)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; } } };
}

async function tabs(h) {
  return (await load("../src/components/profile/profile-section-nav.tsx", { react: h.react, "react/jsx-runtime": runtime, "@/lib/profile-scroll": scroll })).ProfileSectionTabs;
}

test("the tabs stick to the top of the scroll area on the page background with a thin line, and scroll sideways when they do not fit", async () => {
  const h = hooks();
  const ProfileSectionTabs = await tabs(h);
  const nav = h.render(ProfileSectionTabs);
  assert.equal(nav.type, "nav");
  assert.equal(nav.props["aria-label"], "Profile sections");
  for (const name of ["sticky", "top-0", "z-10", "bg-background", "border-b", "border-line"]) assert.ok(classes(nav).includes(name), name);
  for (const name of ["-mx-5", "px-5", "sm:-mx-8", "sm:px-8"]) assert.ok(classes(nav).includes(name), name + ": the background spans the page gutters");
  const list = nodes(nav).find((node) => node.type === "ul");
  for (const name of ["flex", "overflow-x-auto", "-mb-px"]) assert.ok(classes(list).includes(name), name);
  const links = nodes(nav).filter((node) => node.type === "a");
  assert.deepEqual(links.map((link) => [text(link), link.props.href]), [["Overview", "#profile-overview"], ["Education", "#profile-education"], ["Experience", "#profile-experience"], ["Skills", "#profile-skills"],
    ["Projects", "#profile-projects"], ["Certificates", "#profile-certificates"], ["Honours & Awards", "#profile-honours"], ["Languages", "#profile-languages"], ["Publications", "#profile-publications"]], "a tab for every section, in page order");
  for (const link of links) for (const name of ["min-h-11", "whitespace-nowrap", "border-b-2"]) assert.ok(classes(link).includes(name), name);
  assert.ok(nodes(nav).filter((node) => node.type === "li").every((item) => classes(item).includes("shrink-0")));
  const hub = await readFile(new URL("../src/components/profile/profile-hub.tsx", import.meta.url), "utf8");
  assert.match(hub, /<ProfileSectionTabs \/>/);
  const shell = await readFile(new URL("../src/components/layout/app-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /<main id="main-content"[^>]*overflow-y-auto/, "the workspace scrolls in <main>, which the tabs stick to");
});

test("the active tab follows the section in the reading band under the tabs, with aria-current, bold text and a blue underline", async () => {
  const env = browser();
  try {
    const h = hooks();
    const ProfileSectionTabs = await tabs(h);
    let nav = h.render(ProfileSectionTabs);
    nav.props.ref.current = { parentElement: env.page, getBoundingClientRect: () => ({ height: 45 }) };
    nodes(nav).find((node) => node.type === "ul").props.ref.current = null;
    const active = () => nodes(h.render(ProfileSectionTabs)).filter((node) => node.type === "a").filter((link) => link.props["aria-current"] === "true").map(text);
    assert.deepEqual(active(), ["Overview"], "the first tab before anything scrolls");
    h.render(ProfileSectionTabs);
    const cleanups = h.run();
    const [observer] = env.observers;
    assert.equal(observer.options.root, env.main, "observed inside <main>, not the window");
    assert.equal(observer.options.rootMargin, "-69px 0px -55% 0px", "the band starts 24px under the tabs, past the 16px a clicked section keeps above it");
    assert.deepEqual(observer.targets.map(({ id }) => id), scroll.PROFILE_SECTIONS.map(([id]) => id), "the observer watches the list the tabs are made from");
    const report = (...entries) => observer.callback(entries.map(([id, isIntersecting]) => ({ target: env.sections[id], isIntersecting })));

    report(["profile-overview", false], ["profile-experience", true]);
    assert.deepEqual(active(), ["Experience"]);
    const link = nodes(h.render(ProfileSectionTabs)).find((node) => node.type === "a" && text(node) === "Experience");
    for (const name of ["font-semibold", "text-foreground", "border-primary"]) assert.ok(classes(link).includes(name), name);
    const idle = nodes(h.render(ProfileSectionTabs)).find((node) => node.type === "a" && text(node) === "Overview");
    assert.equal(idle.props["aria-current"], undefined);
    for (const name of ["border-transparent", "text-muted"]) assert.ok(classes(idle).includes(name), name);

    report(["profile-education", true]);
    assert.deepEqual(active(), ["Education"], "the first visible section in document order");
    report(["profile-education", false], ["profile-experience", false]);
    assert.deepEqual(active(), ["Education"], "between sections (or past Skills) the last tab stays marked");
    report(["profile-skills", true]);
    assert.deepEqual(active(), ["Skills"]);

    cleanups.forEach((cleanup) => cleanup?.());
    assert.equal(observer.disconnected, true);
    assert.equal(env.main.listeners.scrollend, undefined);
  } finally { env.restore(); }
});

test("a click scrolls the section under the tabs, smoothly only when motion is allowed, and keeps its tab marked meanwhile", async () => {
  for (const reduce of [false, true]) {
    const env = browser({ reduce });
    try {
      const h = hooks();
      const ProfileSectionTabs = await tabs(h);
      const nav = h.render(ProfileSectionTabs);
      nav.props.ref.current = { parentElement: env.page, getBoundingClientRect: () => ({ height: 45 }) };
      h.render(ProfileSectionTabs);
      h.run();
      const [observer] = env.observers;
      const click = (label, extra = {}) => {
        const event = { button: 0, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
        nodes(h.render(ProfileSectionTabs)).find((node) => node.type === "a" && text(node) === label).props.onClick(event);
        return event;
      };
      const active = () => nodes(h.render(ProfileSectionTabs)).filter((node) => node.type === "a" && node.props["aria-current"] === "true").map(text);

      assert.equal(click("Skills", { metaKey: true }).prevented, false, "a modified click opens the anchor as usual");
      const event = click("Skills");
      assert.equal(event.prevented, true);
      assert.deepEqual(env.sections["profile-skills"].scrolled, { behavior: reduce ? "auto" : "smooth", block: "start" });
      assert.deepEqual(env.sections["profile-skills"].focused, { preventScroll: true }, "focus moves to the section, as with an anchor");
      assert.equal(env.sections["profile-skills"].attributes.tabindex, "-1");
      assert.equal(env.history.url, "#profile-skills");
      assert.deepEqual(active(), ["Skills"]);
      observer.callback([{ target: env.sections["profile-education"], isIntersecting: true }]);
      assert.deepEqual(active(), ["Skills"], "sections passed during the scroll do not steal the mark");
      observer.callback([{ target: env.sections["profile-education"], isIntersecting: false }, { target: env.sections["profile-skills"], isIntersecting: true }]);
      env.main.listeners.scrollend();
      assert.deepEqual(active(), ["Skills"], "released when the scroll ends");
      observer.callback([{ target: env.sections["profile-skills"], isIntersecting: false }, { target: env.sections["profile-overview"], isIntersecting: true }]);
      assert.deepEqual(active(), ["Overview"], "and then it follows the scroll again");
      assert.equal(env.timers.length, 1, "a timer releases it where scrollend is not supported");
    } finally { env.restore(); }
  }
});

test("the profile's scroll area keeps anything it brings into view 1rem under the tabs, through scroll-padding-top only", async () => {
  const raw = await readFile(new URL("../src/app/(workspace)/profile/profile-layout.module.css", import.meta.url), "utf8");
  const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => [selector.trim().replace(/\s+/g, " "), body]);
  const rule = (selector) => rules.filter(([name]) => name === selector).map(([, body]) => body).join("");
  // One height for the tabs, readable both on the page and on the <main> that scrolls it.
  assert.match(rule(".workspace, :global(#main-content):has(.workspace)"), /--profile-tabs-height: 2\.75rem;/, "the 44px link row; the active underline covers the line");
  assert.equal(css.match(/--profile-tabs-height:/g).length, 1, "defined once");
  // The scroll container is <main> (app-shell), so the padding goes there, and only while it holds the profile.
  assert.match(rule(":global(#main-content):has(.workspace)"), /scroll-padding-top: calc\(var\(--profile-tabs-height\) \+ 1rem\);/,
    "a focused control, scrollIntoView or an anchor stops 1rem under the tabs (WCAG 2.4.11)");
  assert.equal(css.match(/scroll-padding-top:/g).length, 1);
  assert.doesNotMatch(css, /scroll-margin/, "no scroll-margin-top on the sections: it would add to the padding and push a clicked section 76px under the tabs");
  const shell = await readFile(new URL("../src/components/layout/app-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /<main id="main-content"[^>]*overflow-y-auto/, "<main> is the element that scrolls");
  assert.doesNotMatch(shell, /scroll-p[ty]?-|scroll-m[ty]?-/, "other workspace pages keep their scrolling as it was");
  // The reading band must still start below where a clicked section stops.
  assert.ok(scroll.READING_BAND_OFFSET > 16);
  assert.match(css, /\[data-profile-document\] > section,\s*\.workspace \[data-profile-document\] > \[data-profile-group\] > section \{/);
  assert.match(css, /\[tabindex="-1"\]:focus:not\(:focus-visible\)/, "no outline around a section focused by a click");
  const editor = await readFile(new URL("../src/components/profile/profile-editor.tsx", import.meta.url), "utf8");
  assert.match(editor, /<section id="profile-overview"/);
  assert.match(editor, /<section id="profile-education"/);
});

test("one list makes the tabs, the observed sections and the page's section ids, so no section is left without a tab", async () => {
  const ids = scroll.PROFILE_SECTIONS.map(([id]) => id);
  assert.deepEqual(ids, ["profile-overview", "profile-education", "profile-experience", "profile-skills", "profile-projects", "profile-certificates", "profile-honours", "profile-languages", "profile-publications"]);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  assert.deepEqual(scroll.PROFILE_GROUPS, ids.filter((id) => !scroll.EDITOR_SECTIONS.includes(id)), "the editor renders Overview and Education; the hub renders the rest");
  const hub = await readFile(new URL("../src/components/profile/profile-hub.tsx", import.meta.url), "utf8");
  assert.match(hub, /const groups: Record<ProfileGroupId, ReactNode> = \{/, "a section in the list without content is a type error");
  assert.match(hub, /\{PROFILE_GROUPS\.map\(\(id\) => <div key=\{id\} id=\{id\} data-profile-group/, "the hub's ids come from the list");
  for (const id of ids) assert.doesNotMatch(hub, new RegExp(`id="${id}"`), id + " is not written by hand");
  for (const id of scroll.PROFILE_GROUPS) assert.match(hub, new RegExp(`"${id}": <`), id);
  for (const section of ["ExperienceSection", "ProfileSkills", "ProjectsSection", "CertificatesSection", "HonoursSection", "LanguagesSection", "PublicationsSection"]) {
    assert.equal(hub.match(new RegExp(`<${section}\\b`, "g"))?.length, 1, section + " is rendered once, inside the groups");
  }
});

test("when the tabs do not fit, the marked tab is scrolled into the row sideways only, smoothly only when motion is allowed", async () => {
  for (const reduce of [false, true]) {
    const env = browser({ reduce });
    try {
      const h = hooks();
      const ProfileSectionTabs = await tabs(h);
      const nav = h.render(ProfileSectionTabs);
      nav.props.ref.current = { parentElement: env.page, getBoundingClientRect: () => ({ height: 45 }) };
      // A 300px row 20px from the left; each tab is 100px wide with 20px between.
      const order = scroll.PROFILE_SECTIONS.map(([id]) => id);
      const row = { scrollLeft: 0, clientWidth: 300, calls: [], getBoundingClientRect: () => ({ left: 20 }),
        querySelector(selector) { const index = order.indexOf(selector.match(/#([\w-]+)/)[1]); return index < 0 ? null : { getBoundingClientRect: () => ({ left: 20 + index * 120 - row.scrollLeft, width: 100 }) }; },
        scrollTo(options) { this.calls.push(options); this.scrollLeft = options.left; } };
      nodes(nav).find((node) => node.type === "ul").props.ref.current = row;
      env.main.scrollTo = () => assert.fail("the page never scrolls to show a tab");
      h.render(ProfileSectionTabs);
      h.run();
      assert.deepEqual(row.calls, [], "Overview is already in view");
      const report = (id) => env.observers.at(-1).callback([{ target: env.sections[id], isIntersecting: true }]);
      report("profile-publications");
      h.render(ProfileSectionTabs);
      h.run();
      const behavior = reduce ? "auto" : "smooth";
      assert.deepEqual(row.calls.at(-1), { left: 960 + 100 + 16 - 300, behavior }, "the last tab ends 16px inside the row's right edge");
      env.observers.forEach((observer) => observer.callback([{ target: env.sections["profile-publications"], isIntersecting: false }]));
      env.observers.at(-1).callback([{ target: env.sections["profile-education"], isIntersecting: true }]);
      h.render(ProfileSectionTabs);
      h.run();
      assert.deepEqual(row.calls.at(-1), { left: 120 - 16, behavior }, "back to a tab off the left edge");
      const before = row.calls.length;
      h.render(ProfileSectionTabs);
      h.run();
      assert.equal(row.calls.length, before, "a tab in view does not move the row");
      assert.ok(Object.values(env.sections).every((section) => section.scrolled === null), "no section was scrolled into view");
    } finally { env.restore(); }
  }
});

test("at the end of the scroll area the last section on screen is marked, or the clicked one while it is on screen", async () => {
  const env = browser({ reduce: true });
  try {
    const h = hooks();
    const ProfileSectionTabs = await tabs(h);
    const nav = h.render(ProfileSectionTabs);
    nav.props.ref.current = { parentElement: env.page, getBoundingClientRect: () => ({ height: 45 }) };
    h.render(ProfileSectionTabs);
    const cleanups = h.run();
    const active = () => nodes(h.render(ProfileSectionTabs)).filter((node) => node.type === "a" && node.props["aria-current"] === "true").map(text);
    const [observer] = env.observers;
    assert.equal(typeof env.main.listeners.scroll, "function", "the scroll itself is watched: reaching the end changes no intersection");
    // Scrolled to the end: Languages and Publications are on screen, under the 45px tabs, but neither reaches the reading band.
    observer.callback([{ target: env.sections["profile-honours"], isIntersecting: true }]);
    Object.assign(env.main, { scrollTop: 1000, clientHeight: 800, scrollHeight: 1800 });
    env.sections["profile-honours"].box = { top: -300, bottom: 40 };
    env.sections["profile-languages"].box = { top: 40, bottom: 400 };
    env.sections["profile-publications"].box = { top: 400, bottom: 740 };
    env.main.listeners.scroll();
    assert.deepEqual(active(), ["Publications"], "the last section on screen; Honours is hidden under the tabs");
    // A click on a section that cannot rise under the tabs: the page is already at its end and the clicked tab stays marked.
    nodes(h.render(ProfileSectionTabs)).find((node) => node.type === "a" && text(node) === "Languages").props.onClick({ button: 0, preventDefault() {} });
    assert.deepEqual(env.sections["profile-languages"].scrolled, { behavior: "auto", block: "start" }, "it scrolls as far as it can");
    env.main.listeners.scroll();
    assert.deepEqual(active(), ["Languages"]);
    env.timers.at(-1)();
    assert.deepEqual(active(), ["Languages"], "still marked once the click is released");
    env.main.listeners.scroll();
    assert.deepEqual(active(), ["Languages"], "and while the page stays at its end");
    // Scrolling back up leaves the end: the reading band decides again.
    Object.assign(env.main, { scrollTop: 600 });
    observer.callback([{ target: env.sections["profile-honours"], isIntersecting: false }, { target: env.sections["profile-certificates"], isIntersecting: true }]);
    env.main.listeners.scroll();
    assert.deepEqual(active(), ["Certificates"]);
    Object.assign(env.main, { scrollTop: 1000 });
    env.main.listeners.scroll();
    assert.deepEqual(active(), ["Publications"], "back at the end, the old click no longer counts");
    cleanups.forEach((cleanup) => cleanup?.());
    assert.equal(env.main.listeners.scroll, undefined);
  } finally { env.restore(); }
});

test("nothing adds space after the last section: the page ends with its usual padding", async () => {
  const page = await readFile(new URL("../src/app/(workspace)/profile/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<div className=\{`mx-auto max-w-7xl px-5 py-7 sm:px-8 \$\{styles\.workspace\}`\}>/, "only the usual page padding");
  const css = await readFile(new URL("../src/app/(workspace)/profile/profile-layout.module.css", import.meta.url), "utf8");
  // The page, document, groups and sections: nothing below them but their usual padding. (Entries inside a section are free.)
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]).filter(([selector]) => !/\bli\b|@media|h2/.test(selector));
  assert.ok(rules.some(([selector]) => /^\.workspace,/.test(selector)) && rules.some(([selector]) => selector.startsWith(":global(#main-content)")), "the page and its scroll area are checked");
  for (const [selector, body] of rules) assert.doesNotMatch(body, /padding-bottom|margin-bottom|min-height|(^|[\s;])height\s*:|vh\b/, selector + ": no spacer, bottom padding or minimum height");
  assert.doesNotMatch(css, /::after/, "no generated spacer");
  const hub = await readFile(new URL("../src/components/profile/profile-hub.tsx", import.meta.url), "utf8");
  const nav = await readFile(new URL("../src/components/profile/profile-section-nav.tsx", import.meta.url), "utf8");
  for (const [name, source] of [["hub", hub], ["tabs", nav]]) {
    assert.doesNotMatch(source, /\b(?:pb|mb)-(?:\[|\d{2,})|\bmin-h-(?:screen|dvh|svh|\[)|\bh-(?:screen|dvh|svh)\b/, name + ": no spacer to let the last sections reach the tabs");
  }
  const shell = await readFile(new URL("../src/components/layout/app-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /<main id="main-content" tabIndex=\{-1\} className="min-h-0 min-w-0 flex-1 overflow-y-auto">/, "the scroll area adds no padding of its own");
});

test("pure helpers: the scroll container, the active section and the reading band", () => {
  const main = { tag: "main", parentElement: null };
  const page = { tag: "div", parentElement: main };
  const nav = { tag: "nav", parentElement: page };
  const style = (node) => ({ overflowY: node.tag === "main" ? "auto" : "visible" });
  assert.equal(scroll.scrollContainer(nav, style), main);
  assert.equal(scroll.scrollContainer(nav, () => ({ overflowY: "visible" })), null, "the window");
  assert.equal(scroll.scrollContainer(null, style), null);
  const order = scroll.PROFILE_SECTIONS.map(([id]) => id);
  assert.equal(scroll.pickActiveSection(order, new Set(["profile-skills", "profile-education"]), "profile-overview"), "profile-education");
  assert.equal(scroll.pickActiveSection(order, new Set(), "profile-skills"), "profile-skills", "nothing in the band keeps the last tab");
  assert.equal(scroll.readingBand(44), "-68px 0px -55% 0px");
  assert.equal(scroll.atScrollEnd({ scrollTop: 1000, clientHeight: 800, scrollHeight: 1800 }), true);
  assert.equal(scroll.atScrollEnd({ scrollTop: 999.5, clientHeight: 800, scrollHeight: 1800 }), true, "within a pixel of rounding");
  assert.equal(scroll.atScrollEnd({ scrollTop: 900, clientHeight: 800, scrollHeight: 1800 }), false);
  assert.equal(scroll.atScrollEnd({ scrollTop: 0, clientHeight: 800, scrollHeight: 600 }), false, "a page that does not scroll is never at its end");
  const shown = new Set(["profile-languages", "profile-publications"]);
  assert.equal(scroll.endOfScrollSection(order, shown, null, "profile-honours"), "profile-publications");
  assert.equal(scroll.endOfScrollSection(order, shown, "profile-languages", "profile-honours"), "profile-languages");
  assert.equal(scroll.endOfScrollSection(order, shown, "profile-skills", "profile-honours"), "profile-publications", "a clicked section off screen no longer counts");
  assert.equal(scroll.endOfScrollSection(order, new Set(), null, "profile-honours"), "profile-honours");
  assert.ok(scroll.READING_BAND_OFFSET > 16, "deeper than the 1rem scroll margin");
  const row = { scrollLeft: 100, clientWidth: 300 };
  assert.equal(scroll.inlineScrollTarget(row, { start: 150, width: 80 }), null, "fully in view, padding included");
  assert.equal(scroll.inlineScrollTarget(row, { start: 110, width: 80 }), 94, "too close to the left edge");
  assert.equal(scroll.inlineScrollTarget(row, { start: 350, width: 80 }), 146, "past the right edge");
  assert.equal(scroll.inlineScrollTarget({ scrollLeft: 50, clientWidth: 300 }, { start: 0, width: 80 }), 0, "never below zero");
  assert.equal(scroll.inlineScrollTarget({ scrollLeft: 0, clientWidth: 300 }, { start: 0, width: 80 }), null, "the first tab at the start: nothing to do");
});

test("the right column sticks under the tabs only from 1024px and only while it fits the scroll area's height", async () => {
  assert.equal(scroll.fitsSticky(600, 800, 68), true);
  assert.equal(scroll.fitsSticky(709, 800, 68), false, "600 + 68 + 24 gap fits; 709 + 92 does not");
  assert.equal(scroll.fitsSticky(708, 800, 68), true, "exactly at the limit");
  assert.equal(scroll.fitsSticky(0, 800, 69), false, "not measured yet");
  assert.equal(scroll.fitsSticky(300, 0, 69), false);

  const env = browser();
  try {
    const h = hooks();
    const { ProfileStickyAside } = await load("../src/components/profile/profile-section-nav.tsx", { react: h.react, "react/jsx-runtime": runtime, "@/lib/profile-scroll": scroll });
    const render = () => h.render(ProfileStickyAside, { "aria-label": "Profile completion", "data-profile-sidebar": "", className: "min-w-0 space-y-5", children: "panels" });
    let aside = render();
    assert.equal(aside.type, "aside");
    assert.deepEqual([aside.props["aria-label"], aside.props["data-profile-sidebar"], aside.props.children, aside.props["data-fits"]], ["Profile completion", "", "panels", "false"]);
    assert.ok(classes(aside).includes("lg:data-[fits=true]:sticky"), "sticky from 1024px, when it fits");
    assert.ok(!classes(aside).includes("sticky"), "never sticky on smaller screens");
    assert.ok(classes(aside).includes("lg:top-[calc(var(--profile-tabs-height)+1.5rem)]"), "1.5rem under the tabs");
    assert.ok(classes(aside).includes("min-w-0"));
    const column = { parentElement: env.page, offsetHeight: 600, top: "68px", overflowY: "visible" };
    aside.props.ref.current = column;
    render();
    const [cleanup] = h.run();
    assert.equal(render().props["data-fits"], "true");
    const [resize] = env.resizers;
    assert.deepEqual(resize.targets, [column, env.main], "the column and the scroll area (a collapsed sidebar or a resized window)");
    // A taller column (a long Contact & links card on a short screen) no longer fits, so it scrolls with the page.
    column.offsetHeight = 760;
    resize.callback();
    assert.equal(render().props["data-fits"], "false");
    column.offsetHeight = 500;
    env.main.clientHeight = 560;
    resize.callback();
    assert.equal(render().props["data-fits"], "false", "a short screen: 500 + 68 + 24 > 560");
    env.main.clientHeight = 900;
    resize.callback();
    assert.equal(render().props["data-fits"], "true");
    cleanup();
    assert.equal(resize.disconnected, true);
  } finally { env.restore(); }
  const hub = await readFile(new URL("../src/components/profile/profile-hub.tsx", import.meta.url), "utf8");
  assert.match(hub, /<ProfileStickyAside aria-label="Profile completion" data-profile-sidebar className="min-w-0 space-y-5">/);
  assert.match(hub, /grid items-start/, "the grid does not stretch the column, so it can stick");
});

test("a profile link shows its username: trailing slash, www, parameters, fragments and a missing protocol", () => {
  const { linkHandle } = contact;
  const cases = [
    ["https://www.linkedin.com/in/ana-pop/", "linkedin", "ana-pop"],
    ["https://linkedin.com/in/ana-pop?trk=public_profile&originalSubdomain=ro", "linkedin", "ana-pop"],
    ["www.linkedin.com/in/ana-pop/#about", "linkedin", "ana-pop"],
    ["linkedin.com/in/ana-pop", "linkedin", "ana-pop"],
    ["https://ro.linkedin.com/in/ana-pop-123abc", "linkedin", "ana-pop-123abc"],
    ["https://www.linkedin.com/company/acme-labs/", "linkedin", "acme-labs"],
    ["https://www.linkedin.com/in/ana%C8%99-pop/", "linkedin", "anaș-pop"],
    ["https://www.linkedin.com/feed/", "linkedin", "linkedin.com"],
    ["https://www.linkedin.com/in/", "linkedin", "linkedin.com"],
    ["https://github.com/anapop", "github", "anapop"],
    ["https://github.com/anapop/", "github", "anapop"],
    ["github.com/anapop?tab=repositories", "github", "anapop"],
    ["https://www.github.com/anapop/opportunity-tracker", "github", "anapop"],
    ["https://github.com/", "github", "github.com"],
    ["  https://github.com/anapop  ", "github", "anapop"],
  ];
  for (const [url, service, expected] of cases) assert.equal(linkHandle(url, service), expected, url);
  assert.equal(linkHandle("https://www.ana-pop.dev/portfolio?x=1", "website"), "ana-pop.dev", "a website shows its domain");
});

test("Contact & links read LinkedIn · username on one line, link the full URL and tell screen readers it opens an external site", async () => {
  const { ContactLink } = await load("../src/components/profile/profile-contact-links.tsx", {
    "react/jsx-runtime": runtime, "@/lib/profile-contact": contact,
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
  });
  const href = "https://www.linkedin.com/in/ana-pop/?trk=x";
  const link = ContactLink({ kind: "linkedin", href });
  assert.equal(link.type, "a");
  assert.deepEqual([link.props.href, link.props.target, link.props.rel, link.props.title], [href, "_blank", "noopener noreferrer", href]);
  const parts = nodes(link).filter((node) => node.type === "span");
  assert.equal(text(parts.filter((node) => !classes(node).includes("sr-only"))), "LinkedIn·ana-pop");
  assert.equal(text(link), "LinkedIn·,ana-pop, opens an external site in a new tab");
  assert.equal(parts.find((node) => text(node) === "·").props["aria-hidden"], "true", "the dot is visual only");
  assert.ok(classes(link).includes("whitespace-nowrap"), "never broken over two lines");
  const name = parts.find((node) => text(node) === "ana-pop");
  for (const value of ["min-w-0", "truncate"]) assert.ok(classes(name).includes(value), value + ": a long name ends in an ellipsis");
  assert.ok(classes(link).includes("min-w-0"));
  assert.equal(text(ContactLink({ kind: "github", href: "https://github.com/anapop" })).split(",")[0], "GitHub·");
  assert.equal(text(ContactLink({ kind: "website", href: "https://ana-pop.dev/" })).split(",")[0], "Website·");
  const source = await readFile(new URL("../src/components/profile/profile-contact-links.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /break-all/, "the raw URL is never the link text");
});
