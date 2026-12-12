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

const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" || typeof child === "number" ? String(child) : child && typeof child === "object" ? text(child) : "").join("");
const map = await load("../src/lib/landing-map.ts");

async function compactMap({ reduced = false, counts = { DE: 62, FR: 55, GB: 33, NL: 32, CH: 16, AT: 1 } } = {}) {
  const slots = [], effects = [];
  let cursor = 0, effectCursor = 0;
  const react = {
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof initial === "function" ? initial() : initial;
      return [slots[slot], (next) => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }];
    },
    useEffect(run, deps) {
      const slot = effectCursor++;
      const old = effects[slot];
      if (!old || deps.some((value, index) => value !== old.deps[index])) { old?.cleanup?.(); effects[slot] = { deps, cleanup: run() }; }
    },
    useSyncExternalStore: () => reduced,
  };
  const { HeroMap } = await load("../src/components/landing/hero-map.tsx", {
    react, "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/lib/landing-map": map,
    "./use-reduced-motion": await load("../src/components/landing/use-reduced-motion.ts", { react }),
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
  });
  const countries = map.buildMapCountries(counts, {});
  return { countries, render: () => { cursor = 0; effectCursor = 0; return nodes(HeroMap({ countries, compact: true, className: "mt-10 lg:hidden" })); } };
}

function withIntervals(run) {
  return async () => {
    const intervals = [];
    const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
    globalThis.setInterval = (callback, ms) => { intervals.push({ callback, ms, cleared: false }); return intervals.length - 1; };
    globalThis.clearInterval = (id) => { if (intervals[id]) intervals[id].cleared = true; };
    try { await run(intervals); } finally { globalThis.setInterval = realSet; globalThis.clearInterval = realClear; }
  };
}

test("a compact bubble is a link only if it is a 44x44px target at the widest compact map", () => {
  assert.equal(map.COMPACT_MAP_MAX_WIDTH, 320);
  assert.equal(map.compactBubbleSize(69), 34.5, "sizes scale with the map width (640px design)");
  assert.equal(map.compactBubbleIsLink(87), false);
  assert.equal(map.compactBubbleIsLink(88), true, "88px at 640px is 44px at 320px");
  assert.ok(Math.round(320 * 726 / 760) <= 320 && Math.round(320 * 726 / 760) >= 260, "the compact map stays about 305px tall");
});

test("below 1024px the map is a visualisation: small bubbles are not focusable and hidden from screen readers", withIntervals(async (intervals) => {
  const { render, countries } = await compactMap();
  let tree = render();
  const [root] = tree;
  assert.equal(root.props.className, "min-w-0 mt-10 lg:hidden");
  const frame = tree.find((node) => /aspect-\[760\/726\]/.test(node.props.className ?? ""));
  assert.match(frame.props.className, /@container relative mx-auto aspect-\[760\/726\] w-full max-w-80 overflow-hidden/, "at most 320px wide, clipped, so nothing scrolls sideways");
  assert.equal(frame.props["aria-hidden"], true, "no bubble is large enough, so the whole map is hidden: the pills carry the figures");
  assert.equal(frame.props.role, undefined);
  assert.ok(!tree.some((node) => node.type === "Link"), "no bubble links and no floating card link");
  assert.ok(!tree.some((node) => /rounded-card/.test(node.props.className ?? "")), "no floating card");
  const bubbles = tree.filter((node) => node.type === "span" && node.props.style?.left);
  assert.equal(bubbles.length, countries.length, "every country still has a bubble");
  for (const bubble of bubbles) {
    assert.equal(bubble.props["aria-hidden"], "true");
    assert.equal(bubble.props.tabIndex, undefined);
    assert.equal(bubble.props.onFocus, undefined);
  }
  const de = bubbles.find((node) => node.props.style.left === "50.7%");
  assert.deepEqual({ width: de.props.style.width, font: de.props.style.fontSize }, { width: "10.78125cqw", font: "max(9px, 2.5cqw)" }, "sizes in container units");
  assert.equal(text(de), "62", "large enough bubbles keep their number");
  assert.equal(text(bubbles.find((node) => node.props.style.left === countries.find(({ code }) => code === "AT").x + "%")), "", "tiny bubbles leave the number out");
  const caption = tree.find((node) => node.type === "p");
  assert.equal(caption.props["aria-hidden"], "true");
  assert.equal(text(caption), "Germany · 62 open");

  assert.equal(intervals.filter((entry) => !entry.cleared).length, 1, "the same tour runs");
  intervals.find((entry) => !entry.cleared).callback();
  tree = render();
  assert.equal(text(tree.find((node) => node.type === "p")), "France · 55 open");
}));

test("a compact bubble large enough for touch stays a link inside a labelled group", withIntervals(async () => {
  const { render } = await compactMap({ counts: { DE: 1000, FR: 3 } });
  const tree = render();
  const frame = tree.find((node) => /aspect-\[760\/726\]/.test(node.props.className ?? ""));
  assert.deepEqual({ role: frame.props.role, label: frame.props["aria-label"], hidden: frame.props["aria-hidden"] }, { role: "group", label: "Open opportunities by country", hidden: undefined });
  const links = tree.filter((node) => node.type === "Link");
  assert.deepEqual(links.map((node) => node.props.href), ["/explore?country=DE"]);
  assert.equal(links[0].props["aria-label"], "Germany, 1000 open opportunities");
  assert.equal(links[0].props.prefetch, false);
  assert.match(links[0].props.className, /focus-visible:outline-3 focus-visible:outline-focus/);
  const fr = tree.find((node) => node.type === "span" && node.props.style?.left && node.props["aria-hidden"] === "true");
  assert.ok(fr, "the small bubble stays hidden");
}));

test("the compact map keeps the Pause tour button and stops with reduced motion", withIntervals(async (intervals) => {
  const { render } = await compactMap();
  let tree = render();
  let button = tree.find((node) => node.type === "Button");
  assert.equal(text(button), "Pause tour");
  assert.equal(button.props["aria-pressed"], undefined);
  assert.ok(!nodes(tree.find((node) => /aspect-\[760\/726\]/.test(node.props.className ?? ""))).includes(button), "visible and outside the hidden map");
  button.props.onClick();
  tree = render();
  assert.equal(text(tree.find((node) => node.type === "Button")), "Play tour");
  assert.equal(intervals.filter((entry) => !entry.cleared).length, 0, "paused until resumed (WCAG 2.2.2)");
  for (const node of tree.filter((entry) => /animate-bubble/.test(entry.props.className ?? ""))) {
    assert.ok(node.props.className.split(" ").filter((name) => /animate|transition/.test(name)).every((name) => name.startsWith("motion-safe:")), "motion only when allowed");
  }

  const still = await compactMap({ reduced: true });
  const calm = still.render();
  assert.ok(!calm.some((node) => node.type === "Button"), "no pause button with reduced motion");
}));

test("reduced motion never starts the compact tour", async () => {
  let started = 0;
  const realSet = globalThis.setInterval;
  globalThis.setInterval = () => { started++; return 0; };
  try {
    const { render } = await compactMap({ reduced: true });
    render(); render();
    assert.equal(started, 0);
  } finally { globalThis.setInterval = realSet; }
});

/** Fake element, window and IntersectionObserver for lib/reveal. */
function revealSetup(t, { observer = true, reduced = false, top = 2000, innerHeight = 800 } = {}) {
  const previous = { window: globalThis.window, IntersectionObserver: globalThis.IntersectionObserver };
  const observers = [];
  globalThis.window = { innerHeight, matchMedia: (query) => { assert.equal(query, "(prefers-reduced-motion: reduce)"); return { matches: reduced }; } };
  if (observer) globalThis.IntersectionObserver = class { constructor(callback, options) { this.callback = callback; this.options = options; this.observed = []; this.disconnected = false; observers.push(this); } observe(element) { this.observed.push(element); } disconnect() { this.disconnected = true; } };
  else delete globalThis.IntersectionObserver;
  t.after(() => { globalThis.window = previous.window; if (previous.IntersectionObserver) globalThis.IntersectionObserver = previous.IntersectionObserver; else delete globalThis.IntersectionObserver; });
  return { observers, element: { dataset: {}, getBoundingClientRect: () => ({ top }) } };
}
const { revealOnScroll } = await load("../src/lib/reveal.ts");

test("cards below the fold are marked pending, then shown once when they scroll in", (t) => {
  const { observers, element } = revealSetup(t);
  const cleanup = revealOnScroll(element);
  assert.equal(element.dataset.reveal, "pending");
  assert.equal(observers.length, 1);
  assert.deepEqual(observers[0].observed, [element]);
  observers[0].callback([{ isIntersecting: false }]);
  assert.equal(element.dataset.reveal, "pending");
  observers[0].callback([{ isIntersecting: true }]);
  assert.equal(element.dataset.reveal, "shown");
  assert.equal(observers[0].disconnected, true, "only once");
  cleanup();
  assert.equal(element.dataset.reveal, "shown");
});

test("without an observer, with reduced motion or already on screen, the cards stay visible and untouched", (t) => {
  for (const options of [{ observer: false }, { reduced: true }, { top: 300 }]) {
    const { observers, element } = revealSetup(t, options);
    assert.equal(revealOnScroll(element), undefined);
    assert.deepEqual(element.dataset, {}, "no pending state: content is never hidden");
    assert.equal(observers.length, 0);
  }
});

test("unmounting before the reveal never leaves the cards hidden", (t) => {
  const { observers, element } = revealSetup(t);
  const cleanup = revealOnScroll(element);
  cleanup();
  assert.equal(element.dataset.reveal, undefined);
  assert.equal(observers[0].disconnected, true);
});

test("the reveal CSS hides only pending groups, only when motion is allowed, and keeps the hover lift", async () => {
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const block = css.slice(css.search(/@media \(prefers-reduced-motion: no-preference\) \{\s+\.reveal-group/), css.indexOf("@keyframes reveal-rise"));
  assert.ok(block.length > 0);
  assert.match(block, /\.reveal-group\[data-reveal="pending"\] > \* \{ opacity: 0; translate: 0 0\.75rem; \}/);
  assert.match(block, /\.reveal-group\[data-reveal="shown"\] > \* \{ animation: reveal-rise 500ms cubic-bezier\(0\.2, 0\.7, 0\.2, 1\) backwards; \}/, "backwards fill releases translate for liftOnHover");
  assert.deepEqual([...block.matchAll(/animation-delay: (\d+)ms/g)].map((match) => Number(match[1])), [90, 180, 270, 360, 450], "90ms between cards");
  assert.ok(!/\.reveal-group(?!\[data-reveal)/.test(block.replace(/\.reveal-group\[data-reveal="(pending|shown)"\]/g, "")), "no rule hides cards without the script");

  const { Reveal } = await load("../src/components/landing/reveal.tsx", {
    "react/jsx-runtime": runtime, react: { useRef: (current) => ({ current }), useEffect() {} }, "@/lib/reveal": { revealOnScroll() {} },
  });
  const list = Reveal({ as: "ol", className: "grid", children: "steps" });
  assert.deepEqual({ type: list.type, className: list.props.className, reveal: list.props["data-reveal"] }, { type: "ol", className: "reveal-group grid", reveal: undefined }, "rendered visible");
  assert.equal(Reveal({ children: "cards" }).type, "div");
});
