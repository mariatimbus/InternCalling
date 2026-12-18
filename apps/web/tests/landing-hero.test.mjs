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
const counts = { types: { internship: 140 }, countries: { DE: 62, GB: 33, NL: 32, FR: 55, CH: 16, AT: 1, US: 40, XX: 0 }, remote: 3 };
const catalog = { total: 255, page: 1, page_size: 30, items: [
  { id: "1", title: "Electromagnetic Simulation Intern", organization: "QuantumDiamonds", city: "Munich", country: "DE" },
  { id: "2", title: "Older German role", organization: "Other", city: "Berlin", country: "DE" },
  { id: "3", title: "Remote role", organization: "Nowhere", city: null, country: null },
  { id: "4", title: "AI Engineer Internship", organization: null, city: "Paris", country: "fr" },
  { id: "5", title: "Software Engineer Intern", organization: "Sierra", city: null, country: "GB" },
] };

test("bubbles come from counts: mapped countries only, sized 22 + sqrt(n) * 6, largest first", () => {
  const countries = map.buildMapCountries(counts.countries);
  assert.deepEqual(countries.map(({ code }) => code), ["DE", "FR", "GB", "NL", "CH", "AT"], "US has no position and XX has no postings");
  const [de] = countries;
  assert.deepEqual({ x: de.x, y: de.y, n: de.n, size: de.size, fontSize: de.fontSize }, { x: 50.7, y: 40.7, n: 62, size: Math.round(22 + Math.sqrt(62) * 6), fontSize: 16 });
  assert.equal(de.size, 69);
  const at = countries.find(({ code }) => code === "AT");
  assert.equal(at.size, 28);
  assert.equal(at.fontSize, 11);
  assert.equal(map.bubbleFontSize(40), 13);
  assert.deepEqual(map.buildMapCountries(null), []);
  assert.deepEqual(map.buildMapCountries({ DE: -3, FR: 1.5, GB: "4" }), [], "only positive whole counts make a bubble");
  assert.equal(map.countryCount(counts.countries), 7, "the Countries figure counts every country with postings, mapped or not");
});

test("country links, labels and in-names", () => {
  const byCode = Object.fromEntries(map.buildMapCountries(counts.countries).map((country) => [country.code, country]));
  assert.equal(byCode.DE.href, "/explore?country=DE");
  assert.equal(byCode.DE.label, "Germany, 62 open opportunities");
  assert.equal(byCode.AT.label, "Austria, 1 open opportunity");
  assert.equal(byCode.GB.inName, "the UK");
  assert.equal(byCode.NL.inName, "the Netherlands");
  assert.equal(byCode.FR.inName, "France");
  assert.deepEqual(map.tourCodes(Object.values(byCode)), ["DE", "FR", "GB", "NL", "CH"]);
});

test("pills list every country from counts, sorted by count, with Intl names for unmapped codes", () => {
  const pills = map.buildCountryPills({ ...counts.countries, se: 1, BAD: 9, MX: -1 });
  assert.deepEqual(pills.map(({ code, n }) => `${code}:${n}`), ["DE:62", "FR:55", "US:40", "GB:33", "NL:32", "CH:16", "AT:1", "SE:1"],
    "lowercase codes are normalised, invalid codes and non-positive counts are dropped, ties sort by name");
  assert.equal(pills.find(({ code }) => code === "US").name, "United States");
  assert.equal(pills.find(({ code }) => code === "US").label, "United States, 40 open opportunities");
  assert.equal(map.countryName("GB"), "United Kingdom");
  assert.equal(map.countryCount({ ...counts.countries, BAD: 9 }), 7, "the Countries figure counts exactly the pills");
  assert.deepEqual(map.buildCountryPills(null), []);
});

test("latest posting is the first catalog item per country", () => {
  const latest = map.latestPostingByCountry(catalog.items);
  assert.deepEqual(latest, {
    DE: { title: "Electromagnetic Simulation Intern", where: "QuantumDiamonds · Munich" },
    FR: { title: "AI Engineer Internship", where: "Paris" },
    GB: { title: "Software Engineer Intern", where: "Sierra" },
  });
  const byCode = Object.fromEntries(map.buildMapCountries(counts.countries, latest).map((country) => [country.code, country]));
  assert.equal(byCode.DE.latest.title, "Electromagnetic Simulation Intern");
  assert.equal(byCode.NL.latest, null, "no posting in the page hides the block");
});

test("the card opens on the left of bubbles past 58%", () => {
  assert.deepEqual(map.cardPlacement({ x: 50.7, y: 40.7, size: 69 }), { left: "50.7%", top: "40.7%", transform: "translate(48.5px, -50%)" });
  assert.deepEqual(map.cardPlacement({ x: 83.9, y: 60, size: 34 }), { left: "83.9%", top: "60%", transform: "translate(calc(-100% - 31px), -50%)" });
});

async function mapHarness({ reduced = false } = {}) {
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
      if (!old || deps.some((value, index) => value !== old.deps[index])) {
        old?.cleanup?.();
        effects[slot] = { deps, cleanup: run() };
      }
    },
    useSyncExternalStore: () => reduced,
  };
  const reducedModule = await load("../src/components/landing/use-reduced-motion.ts", { react });
  const { HeroMap } = await load("../src/components/landing/hero-map.tsx", {
    react, "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/lib/landing-map": map, "./use-reduced-motion": reducedModule,
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
  });
  const countries = map.buildMapCountries(counts.countries, map.latestPostingByCountry(catalog.items));
  return () => { cursor = 0; effectCursor = 0; return nodes(HeroMap({ countries })); };
}

test("the map renders one linked bubble per country and a card for the active one", async () => {
  const intervals = [];
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  globalThis.setInterval = (callback, ms) => { intervals.push({ callback, ms, cleared: false }); return intervals.length - 1; };
  globalThis.clearInterval = (id) => { if (intervals[id]) intervals[id].cleared = true; };
  try {
    const render = await mapHarness();
    let tree = render();
    const bubbles = tree.filter((node) => node.type === "Link" && node.props["aria-label"]);
    assert.equal(bubbles.length, 6);
    const de = bubbles.find((node) => node.props.href === "/explore?country=DE");
    assert.equal(de.props["aria-label"], "Germany, 62 open opportunities");
    assert.equal(de.props.prefetch, false);
    assert.deepEqual({ left: de.props.style.left, top: de.props.style.top, width: de.props.style.width }, { left: "50.7%", top: "40.7%", width: 69 });
    assert.match(text(tree.find((node) => node.props.className?.includes("rounded-card"))), /^Germany62 openLatest postingElectromagnetic Simulation InternQuantumDiamonds · MunichSee all 62 in Germany/);

    const live = intervals.filter((entry) => !entry.cleared);
    assert.equal(live.length, 1, "the tour starts when motion is allowed");
    assert.equal(live[0].ms, 3000);
    live[0].callback();
    tree = render();
    assert.match(text(tree.find((node) => node.props.className?.includes("rounded-card"))), /^France55 open.*See all 55 in France$/);

    tree.find((node) => node.props.href === "/explore?country=GB" && node.props["aria-label"]).props.onMouseEnter();
    tree = render();
    const card = tree.find((node) => node.props.className?.includes("rounded-card"));
    assert.match(text(card), /See all 33 in the UK$/);
    assert.equal(nodes(card).find((node) => node.type === "Link").props.href, "/explore?country=GB");
    assert.ok(intervals.every((entry) => entry.cleared), "hover stops the tour");

    tree.find((node) => node.props.href === "/explore?country=NL" && node.props["aria-label"]).props.onFocus();
    tree = render();
    const nl = text(tree.find((node) => node.props.className?.includes("rounded-card")));
    assert.ok(!nl.includes("Latest posting"), "no posting in the catalog page hides the block");
    assert.match(nl, /See all 32 in the Netherlands$/);
    tree.find((node) => node.props.href === "/explore?country=NL" && node.props["aria-label"]).props.onBlur();
    render();
    assert.equal(intervals.filter((entry) => !entry.cleared).length, 1, "the tour resumes after focus leaves");
  } finally {
    globalThis.setInterval = realSet;
    globalThis.clearInterval = realClear;
  }
});

test("Pause tour stops the tour until the visitor resumes it (WCAG 2.2.2)", async () => {
  const intervals = [];
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  globalThis.setInterval = (callback, ms) => { intervals.push({ callback, ms, cleared: false }); return intervals.length - 1; };
  globalThis.clearInterval = (id) => { if (intervals[id]) intervals[id].cleared = true; };
  const running = () => intervals.filter((entry) => !entry.cleared).length;
  try {
    const render = await mapHarness();
    let tree = render();
    let button = tree.find((node) => node.type === "Button");
    assert.equal(button.props.variant, "ghost");
    assert.equal(button.props["aria-pressed"], undefined, "the changing label carries the state, so no aria-pressed");
    assert.equal(text(button), "Pause tour");
    assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "pause");
    assert.equal(running(), 1);

    button.props.onClick();
    tree = render();
    button = tree.find((node) => node.type === "Button");
    assert.equal(button.props["aria-pressed"], undefined);
    assert.equal(text(button), "Play tour");
    assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "play");
    assert.equal(running(), 0, "pausing clears the timer");

    const de = () => tree.find((node) => node.props.href === "/explore?country=DE" && node.props["aria-label"]);
    de().props.onMouseEnter();
    tree = render();
    de().props.onMouseLeave();
    tree = render();
    assert.equal(running(), 0, "leaving a bubble does not undo the pause");

    tree.find((node) => node.type === "Button").props.onClick();
    tree = render();
    assert.equal(running(), 1, "Play tour resumes it");
    assert.equal(text(tree.find((node) => node.type === "Button")), "Pause tour");
  } finally {
    globalThis.setInterval = realSet;
    globalThis.clearInterval = realClear;
  }
});

test("reduced motion never starts the tour and hides the pause button", async () => {
  let started = 0;
  const realSet = globalThis.setInterval;
  globalThis.setInterval = () => { started++; return 0; };
  try {
    const render = await mapHarness({ reduced: true });
    render();
    const tree = render();
    assert.equal(started, 0);
    assert.ok(!tree.some((node) => node.type === "Button"));
  } finally {
    globalThis.setInterval = realSet;
  }
});

test("count-up eases out over 1.4 seconds", async () => {
  const stats = await load("../src/components/landing/hero-stats.tsx", {
    react: { useEffect() {}, useState: (value) => [value, () => {}] }, "react/jsx-runtime": runtime,
    "./use-reduced-motion": { usePrefersReducedMotion: () => true },
  });
  assert.equal(stats.COUNT_UP_MS, 1400);
  assert.equal(stats.countUpProgress(0), 0);
  assert.equal(stats.countUpProgress(1400), 1);
  assert.equal(stats.countUpProgress(5000), 1);
  assert.ok(stats.countUpProgress(700) > 0.5, "ease-out runs ahead of linear");
  const tree = nodes(stats.HeroStats({ stats: [{ label: "Open opportunities", value: 255 }, { label: "Countries", value: 17 }] }));
  assert.deepEqual(tree.filter((node) => node.type === "dd").map(text), ["255255", "1717", "Daily"], "reduced motion shows final values");
});

async function hero() {
  return load("../src/components/landing/landing-hero.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "@/lib/landing-map": map, "./hero-map": { HeroMap: "HeroMap" }, "./hero-stats": { HeroStats: "HeroStats" },
  });
}

test("the hero renders without the map or figures when counts and the catalog fail", async () => {
  const { LandingHero } = await hero();
  const tree = nodes(LandingHero({ counts: null, latest: null, openTotal: null }));
  assert.equal(text(tree.find((node) => node.type === "h1")), "Find your first role in European tech.");
  assert.ok(!tree.some((node) => node.type === "HeroMap" || node.type === "HeroStats"));
  assert.ok(!tree.some((node) => node.type === "Link" && node.props.href.startsWith("/explore?country=")));
  const intro = text(tree.find((node) => node.type === "p" && text(node).includes("job boards")));
  assert.ok(!/\d/.test(intro), "no invented country number");
  assert.deepEqual(tree.filter((node) => node.type === "strong").map(text), ["eligible", "matches your CV"]);
  assert.deepEqual(tree.filter((node) => node.type === "Link").map((node) => node.props.href), ["/explore", "/sign-up"]);
});

test("the hero wires counts, latest postings and pills; a failed catalog only drops the latest posting", async () => {
  const { LandingHero } = await hero();
  let tree = nodes(LandingHero({ counts, latest: catalog, openTotal: 255 }));
  const maps = tree.filter((node) => node.type === "HeroMap");
  assert.equal(maps.length, 2, "one map per breakpoint, from the same data");
  const mapNode = maps.find((node) => !node.props.compact);
  const compactMap = maps.find((node) => node.props.compact);
  assert.equal(mapNode.props.countries.find(({ code }) => code === "DE").latest.where, "QuantumDiamonds · Munich");
  assert.match(mapNode.props.className, /hidden lg:block/);
  assert.equal(compactMap.props.countries, mapNode.props.countries, "no new data: the same countries");
  assert.equal(compactMap.props.className, "mt-10 lg:hidden", "below 1024px, in the text column");
  assert.deepEqual(tree.find((node) => node.type === "HeroStats").props.stats, [{ label: "Open opportunities", value: 255 }, { label: "Countries", value: 7 }]);
  assert.match(text(tree.find((node) => node.type === "p" && text(node).includes("job boards"))), /^Open roles in 7 countries/);
  const pillsNode = tree.find((node) => node.type?.name === "CountryPills");
  assert.match(pillsNode.props.className, /mt-6 lg:hidden/, "the pills stay the controls below 1024px");
  const column = tree.find((node) => node.type === "div" && [node.props.children].flat().includes(compactMap));
  const order = [column.props.children].flat();
  assert.ok(order.indexOf(compactMap) < order.indexOf(pillsNode), "the map sits above the pills");
  assert.ok(order.findIndex((node) => node?.type === "HeroStats") < order.indexOf(compactMap), "and below the hero text and figures");
  const pillTree = nodes(pillsNode.type(pillsNode.props));
  const pills = pillTree.filter((node) => node.type === "Link");
  assert.deepEqual(pills.map((node) => text(node)), ["Germany · 62", "France · 55", "United States · 40", "United Kingdom · 33", "Netherlands · 32", "Switzerland · 16", "Austria · 1"],
    "every country in counts, most postings first, including those without a map position");
  assert.equal(pills.length, 7, "pills match the Countries figure");
  assert.equal(pills.find((node) => text(node).startsWith("United States")).props.href, "/explore?country=US");
  for (const bubble of mapNode.props.countries) assert.ok(pills.some((node) => node.props.href === bubble.href), "each bubble link is also a pill: " + bubble.code);
  assert.ok(!mapNode.props.countries.some(({ code }) => code === "US"), "the map keeps only countries with a position");
  assert.equal(pills[0].props["aria-label"], "Germany, 62 open opportunities");

  tree = nodes(LandingHero({ counts, latest: null, openTotal: null }));
  assert.ok(tree.find((node) => node.type === "HeroMap").props.countries.every(({ latest }) => latest === null));
  assert.deepEqual(tree.find((node) => node.type === "HeroStats").props.stats, [{ label: "Countries", value: 7 }]);
});

test("the landing page asks for counts and one 30-item page, and survives their failure", async () => {
  const calls = [];
  const page = async (fail) => {
    const { default: Home } = await load("../src/app/(public)/page.tsx", {
      "react/jsx-runtime": runtime, "@/lib/account-deletion": { ACCOUNT_DELETED_NOTICE: "Your account was deleted." },
      "@/components/jobs/public-opportunity-card": { PublicOpportunityCard: "Card" },
      "@/components/landing/how-it-works": { HowItWorks: "HowItWorks" },
      "@/components/landing/view-all-link": { ViewAllLink: "ViewAllLink" },
      "@/components/landing/reveal": { Reveal: "Reveal" },
      "@/components/ui/empty-state": { EmptyState: "Empty" }, "@/components/ui/error-state": { ErrorState: "Error" },
      "@/components/landing/landing-hero": { LandingHero: "LandingHero" },
      "@/components/landing/company-marquee": { CompanyMarquee: "CompanyMarquee" },
      "@/components/landing/matching-section": { MatchingSection: "MatchingSection" },
      "@/lib/landing-companies": { uniqueCompanies: (items) => items.map(({ organization }) => organization) },
      "@/lib/company-viewer": { getPublicViewer: async () => globalThis.__viewer ?? null }, "@/lib/companies": { getCompanyDirectory: async () => { if (fail) throw new Error("down"); return { companies: [] }; } },
      "@/lib/api/catalog": {
        getPublicCatalog: async (options) => { calls.push(options); if (fail) throw new Error("down"); return catalog; },
        getPublicCounts: async () => { if (fail) throw new Error("down"); return counts; },
      },
    });
    return nodes(await Home());
  };
  const rendered = await page(false);
  const ok = rendered.find((node) => node.type === "LandingHero").props;
  assert.deepEqual(calls.map(({ pageSize }) => pageSize).sort((a, b) => a - b), [30], "the band and the opportunity grid add no request");
  assert.deepEqual(rendered.find((node) => node.type === "CompanyMarquee").props.companies, catalog.items.map(({ organization }) => organization),
    "the band reuses the hero's 30-item page");
  const order = rendered.map((node) => node.type === "section" ? node.props["aria-labelledby"] : node.type)
    .filter((type) => ["LandingHero", "CompanyMarquee", "MatchingSection", "opportunities-heading", "HowItWorks"].includes(type));
  assert.deepEqual(order, ["LandingHero", "CompanyMarquee", "MatchingSection", "opportunities-heading", "HowItWorks"], "mockup order");
  assert.deepEqual({ counts: ok.counts, total: ok.latest.total, openTotal: ok.openTotal }, { counts, total: 255, openTotal: 255 });
  const failed = await page(true);
  assert.deepEqual(failed.find((node) => node.type === "LandingHero").props, { counts: null, latest: null, openTotal: null, viewer: null });
  try {
    for (const [profileComplete, viewer] of [[true, "complete"], [false, "incomplete"]]) {
      globalThis.__viewer = { email: "ana@example.invalid", imageUrl: null, profileComplete };
      assert.equal((await page(false)).find((node) => node.type === "LandingHero").props.viewer, viewer, "the header's session check, reused");
    }
  } finally { delete globalThis.__viewer; }
  assert.ok(failed.some((node) => node.type === "Error"), "the existing list keeps its own error state");
});
