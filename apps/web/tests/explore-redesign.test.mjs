import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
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
/** Expands local function components so the tree holds only host elements and mocked components. */
const expand = (tree) => {
  if (Array.isArray(tree)) return tree.map(expand);
  if (!tree || typeof tree !== "object") return tree;
  if (typeof tree.type === "function") return expand(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: expand(tree.props.children) } };
};
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" || typeof child === "number" ? String(child) : child && typeof child === "object" ? text(child) : "").join("");
const link = { default: "Link", __esModule: true };

const opportunities = await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) });
const landingMap = await load("../src/lib/landing-map.ts");
const filtersModule = await load("../src/lib/explore-filters.ts", { "./landing-map": landingMap, "./opportunities": opportunities });
const counts = { types: { internship: 120, job: 40, research: 9, hackathon: 0 }, countries: { DE: 60, FR: 50, GB: 30, NL: 20, CH: 10, AT: 4 }, remote: 25 };
const none = { search: "", type: "", country: "", remote: false, sort: "recent" };

async function explorePage(query = {}, { catalog = { items: [{ id: "a" }], page: 1, page_size: 30, total: 169 }, countsResult = counts } = {}) {
  const { default: ExplorePage } = await load("../src/app/(public)/explore/page.tsx", {
    "react/jsx-runtime": runtime,
    "next/link": link,
    "@/lib/api/catalog": { getPublicCatalog: async () => { if (!catalog) throw new Error("down"); return catalog; }, getPublicCounts: async () => countsResult },
    "@/lib/explore-filters": filtersModule,
    "@/components/jobs/explore-results": { ExploreResults: "ExploreResults" },
    "@/components/explore/explore-filter-sheet": { ExploreFilterSheet: "ExploreFilterSheet" },
    "@/components/explore/explore-sort": { ExploreSort: "ExploreSort" },
    "@/components/explore/filter-controls": await load("../src/components/explore/filter-controls.tsx", { "react/jsx-runtime": runtime, "next/link": link, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" } }),
    "@/components/ui/search-bar": await load("../src/components/ui/search-bar.tsx", { "react/jsx-runtime": runtime, "@/components/ui/icon": { Icon: "Icon" } }),
    "@/components/ui/error-state": { ErrorState: "ErrorState" },
    "@/components/ui/field": { fieldControl: "control" },
    "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "./load-more-action": { loadExplorePage: () => {} },
  });
  return expand(await ExplorePage({ searchParams: Promise.resolve(query) }));
}
const navs = (tree, label) => nodes(tree).filter((node) => node.type === "nav" && node.props["aria-label"] === label);
const pills = (nav) => nodes(nav).filter((node) => node.type === "Link");

test("type pills are links with real counts, only for types with postings, and mark the selected type with aria-current", async () => {
  const tree = await explorePage({ type: "job" });
  const [desktop, mobile] = navs(tree, "Opportunity type");
  assert.ok(desktop && mobile, "desktop and mobile both offer type pills");
  const links = pills(desktop);
  assert.deepEqual(links.map(text), ["All169", "Internship120", "Job40", "Research9", "Remote only25"]);
  assert.ok(!links.some((node) => text(node).startsWith("Hackathon")), "a type without postings has no pill");
  const job = links.find((node) => text(node).startsWith("Job"));
  assert.equal(job.props["aria-current"], "true");
  assert.equal(job.props.href, "/explore", "the selected type clears its filter");
  assert.equal(links.find((node) => text(node).startsWith("Internship")).props.href, "/explore?type=internship");
  assert.equal(links.find((node) => text(node).startsWith("All")).props["aria-current"], undefined);
  assert.ok(!nodes(tree).some((node) => node.type === "input" && node.props.type === "checkbox" && node.props.className?.includes("sr-only")), "no hidden checkboxes");
  assert.ok(mobile.props.className.includes("overflow-x-auto"), "mobile type pills scroll sideways");
});

test("the remote pill toggles ?remote and keeps the other filters", async () => {
  const off = pills(navs(await explorePage({ q: "data", country: "DE" }), "Opportunity type")[0]).find((node) => text(node).startsWith("Remote only"));
  assert.equal(off.props.href, "/explore?q=data&country=DE&remote=1");
  assert.equal(off.props["aria-current"], undefined);
  const on = pills(navs(await explorePage({ q: "data", country: "DE", remote: "1" }), "Opportunity type")[0]).find((node) => text(node).startsWith("Remote only"));
  assert.equal(on.props.href, "/explore?q=data&country=DE");
  assert.equal(on.props["aria-current"], "true");
});

test("popular countries show the top five by postings and set or clear ?country", async () => {
  const [popular] = navs(await explorePage({ country: "FR", type: "internship" }), "Popular countries");
  const links = pills(popular);
  assert.deepEqual(links.map(text), ["Germany60", "France50", "United Kingdom30", "Netherlands20", "Switzerland10"]);
  assert.equal(links[0].props.href, "/explore?type=internship&country=DE");
  assert.equal(links[1].props["aria-current"], "true");
  assert.equal(links[1].props.href, "/explore?type=internship", "the selected country clears its filter");
});

test("search, country and Search share one GET form that keeps type and remote", async () => {
  const tree = await explorePage({ type: "job", remote: "1", country: "GB" });
  const form = nodes(tree).find((node) => node.type === "form" && nodes(node).some((child) => child.type === "select"));
  assert.equal(form.props.action, "/explore");
  assert.equal(form.props.method, undefined, "GET, so it works without JavaScript");
  const fields = nodes(form).filter((node) => node.type === "input" || node.type === "select").map((node) => [node.props.name, node.props.value ?? node.props.defaultValue]);
  assert.deepEqual(fields, [["q", ""], ["country", "GB"], ["type", "job"], ["remote", "1"]]);
  assert.ok(nodes(form).some((node) => node.type === "button" && node.props.type === "submit" && text(node) === "Search"));
  assert.ok(nodes(tree).some((node) => node.type === "label" && node.props.htmlFor === "explore-search" && text(node) === "Search opportunities"));
});

test("active filters are removable tags, each dropping only its parameter, with Clear all", async () => {
  const tree = await explorePage({ q: "rust", type: "internship", country: "NL", remote: "1" });
  const list = nodes(tree).find((node) => node.type === "ul" && node.props["aria-label"] === "Active filters");
  const tags = pills(list);
  assert.deepEqual(tags.map((node) => node.props["aria-label"]), ["Remove filter “rust”", "Remove filter Internship", "Remove filter Netherlands", "Remove filter Remote only", undefined]);
  assert.deepEqual(tags.map((node) => node.props.href), [
    "/explore?type=internship&country=NL&remote=1", "/explore?q=rust&country=NL&remote=1", "/explore?q=rust&type=internship&remote=1", "/explore?q=rust&type=internship&country=NL", "/explore"]);
  assert.equal(text(tags.at(-1)), "Clear all");
  assert.ok(tags.slice(0, 4).every((node) => nodes(node).some((child) => child.type === "Icon" && child.props.name === "x")));
  const sorted = pills(nodes(await explorePage({ country: "NL", sort: "deadline" })).find((node) => node.type === "ul" && node.props["aria-label"] === "Active filters"));
  assert.deepEqual(sorted.map((node) => node.props.href), ["/explore?sort=deadline", "/explore?sort=deadline"], "removing a filter or clearing all keeps the chosen order");
  assert.equal(nodes(await explorePage()).find((node) => node.type === "ul" && node.props["aria-label"] === "Active filters"), undefined, "no tags without filters");
});

test("the results bar announces the total and offers Sort by with the current filters and order", async () => {
  const tree = await explorePage();
  const heading = nodes(tree).find((node) => node.props["aria-live"] === "polite");
  assert.equal(heading.type, "h2");
  assert.equal(text(heading), "169 opportunities");
  assert.ok(!nodes(tree).some((node) => node.type === "p" && text(node) === "Newest first"), "no static label any more");
  assert.deepEqual(nodes(tree).find((node) => node.type === "ExploreSort").props.filters, none);
  const filtered = await explorePage({ q: "rust", type: "job", country: "DE", remote: "1", sort: "company" });
  assert.deepEqual(nodes(filtered).find((node) => node.type === "ExploreSort").props.filters, { search: "rust", type: "job", country: "DE", remote: true, sort: "company" });
});

test("Sort by is a GET form to /explore that keeps the filters and submits on change, with a no-JavaScript button", async () => {
  const { ExploreSort } = await load("../src/components/explore/explore-sort.tsx", {
    react: { useId: () => "sort" }, "react/jsx-runtime": runtime, "next/form": { __esModule: true, default: "Form" }, "@/lib/explore-filters": filtersModule,
  });
  const tree = ExploreSort({ filters: { search: "rust", type: "job", country: "DE", remote: true, sort: "deadline" } });
  assert.equal(tree.type, "Form");
  assert.equal(tree.props.action, "/explore");
  assert.equal(tree.props.scroll, false, "the list stays in place");
  const hidden = nodes(tree).filter((node) => node.type === "input").map((node) => [node.props.type, node.props.name, node.props.value]);
  assert.deepEqual(hidden, [["hidden", "q", "rust"], ["hidden", "type", "job"], ["hidden", "country", "DE"], ["hidden", "remote", "1"]]);
  const select = nodes(tree).find((node) => node.type === "select");
  assert.equal(select.props.name, "sort");
  assert.equal(select.props.defaultValue, "deadline");
  assert.equal(nodes(tree).find((node) => node.type === "label").props.htmlFor, select.props.id);
  assert.equal(text(nodes(tree).find((node) => node.type === "label")), "Sort by");
  assert.deepEqual(nodes(select).filter((node) => node.type === "option").map((node) => [node.props.value, text(node)]),
    [["recent", "Newest first"], ["deadline", "Deadline soonest"], ["company", "Company A–Z"]]);
  let submitted = 0;
  select.props.onChange({ currentTarget: { form: { requestSubmit: () => { submitted++; } } } });
  assert.equal(submitted, 1, "a choice submits at once with JavaScript");
  const fallback = nodes(tree).find((node) => node.type === "noscript");
  assert.equal(nodes(fallback).find((node) => node.type === "button").props.type, "submit");
  const bare = ExploreSort({ filters: none });
  assert.deepEqual(nodes(bare).filter((node) => node.type === "input"), [], "no filters, no hidden fields");
});

test("the chosen order is read from ?sort, kept by every filter link and the search form, and left out when it is the default", async () => {
  assert.equal(filtersModule.readExploreFilters({ sort: "company" }).sort, "company");
  assert.equal(filtersModule.readExploreFilters({ sort: "match" }).sort, "recent", "unknown orders fall back to newest first");
  assert.equal(filtersModule.exploreHref({ ...none, sort: "deadline" }, { type: "job" }), "/explore?type=job&sort=deadline");
  assert.equal(filtersModule.exploreHref({ ...none, sort: "recent" }, { type: "job" }), "/explore?type=job");
  assert.equal(filtersModule.clearFiltersHref({ search: "x", type: "job", country: "DE", remote: true, sort: "company" }), "/explore?sort=company");
  const tree = await explorePage({ type: "job", sort: "deadline" });
  const bar = nodes(tree).find((node) => node.type === "form" && node.props.role === "search");
  assert.ok(nodes(bar).some((node) => node.type === "input" && node.props.name === "sort" && node.props.value === "deadline"), "searching keeps the order");
  assert.ok(navs(tree, "Opportunity type").flatMap(pills).every((pill) => pill.props.href.includes("sort=deadline")), "type pills keep the order");
  const fallback = nodes(tree).find((node) => node.type === "noscript");
  assert.ok(nodes(fallback).some((node) => node.type === "input" && node.props.name === "sort" && node.props.value === "deadline"));
});

test("the header uses real counts and links to the match score", async () => {
  const tree = await explorePage();
  assert.equal(text(nodes(tree).find((node) => node.type === "h1")), "Explore opportunities");
  assert.ok(nodes(tree).some((node) => node.type === "p" && text(node).startsWith("169 open roles in 6 countries")));
  const card = nodes(tree).find((node) => node.type === "Link" && node.props.href === "/jobs");
  assert.ok(text(card).includes("See your match score"));
  assert.ok(!text(tree).includes("Find my matches"));
  const fallback = await explorePage({}, { countsResult: null });
  assert.ok(!text(fallback).includes("undefined") && text(fallback).includes("straight from employers"));
  assert.ok(text(tree).includes("Applications take place on the official source website."), "the closing note stays");
});

test("the empty state offers Clear all filters only when filters are set", async () => {
  const empty = { items: [], page: 1, page_size: 30, total: 0 };
  const filtered = await explorePage({ country: "AT" }, { catalog: empty });
  assert.ok(text(filtered).includes("No opportunities match these filters"));
  const clear = nodes(filtered).find((node) => node.type === "Link" && text(node) === "Clear all filters");
  assert.equal(clear.props.href, "/explore");
  assert.ok(!nodes(filtered).some((node) => node.type === "ExploreResults"));
  const bare = await explorePage({}, { catalog: empty });
  assert.ok(text(bare).includes("No opportunities available yet"));
  assert.ok(!nodes(bare).some((node) => text(node) === "Clear all filters"));
});

test("mobile has the search bar, the Filters sheet counting type and remote only, and a no-JavaScript fallback", async () => {
  const tree = await explorePage({ type: "job", country: "DE", remote: "1" });
  const sheet = nodes(tree).find((node) => node.type === "ExploreFilterSheet");
  assert.equal(sheet.props.activeCount, 2, "the country is in the search bar, so the Filters badge does not count it");
  assert.deepEqual(sheet.props.filters, { search: "", type: "job", country: "DE", remote: true, sort: "recent" });
  assert.equal(sheet.props.countries, undefined, "no country list in the sheet");
  const bar = nodes(tree).find((node) => node.type === "form" && node.props.role === "search");
  assert.equal(nodes(bar).find((node) => node.type === "select").props.name, "country", "the only country select is in the bar");
  assert.equal(nodes(tree).filter((node) => node.type === "select" && node.props.name === "country").length, 1);
  const fallback = nodes(tree).find((node) => node.type === "noscript");
  assert.ok(!nodes(fallback).some((node) => node.type === "select"), "the fallback has no second country select");
  assert.ok(nodes(fallback).some((node) => node.type === "input" && node.props.type === "hidden" && node.props.name === "country" && node.props.value === "DE"), "it keeps the country");
  assert.ok(nodes(fallback).some((node) => node.type === "input" && node.props.name === "remote"));
  assert.ok(nodes(tree).some((node) => node.type === "form" && node.props.role === "search"));
});

test("a failed catalog request shows the error state", async () => {
  const tree = await explorePage({}, { catalog: null });
  assert.ok(nodes(tree).some((node) => node.type === "ErrorState"));
});

test("filter helpers: counts, active filter count and the summary", () => {
  assert.equal(filtersModule.sheetFilterCount({ ...none, search: "x" }), 0, "search is not a sheet filter");
  assert.equal(filtersModule.sheetFilterCount({ ...none, type: "job", remote: true }), 2);
  assert.equal(filtersModule.sheetFilterCount({ ...none, country: "DE" }), 0, "the country is in the search bar, not the sheet");
  assert.deepEqual(filtersModule.catalogSummary(counts), { total: 169, countries: 6 });
  assert.equal(filtersModule.catalogSummary(null), null);
  assert.equal(filtersModule.exploreHref({ ...none, search: "  " }), "/explore", "blank search is dropped");
  assert.deepEqual(filtersModule.readExploreFilters({ type: "bogus", country: "de", remote: "yes", page: "3" }), { ...none, page: 3 });
  const options = filtersModule.countryOptions({ ...none, country: "PL" }, counts);
  assert.ok(options.some((option) => option.code === "PL" && option.total === 0), "a selected country stays listed");
});

test("results use the compact card grid, three, two or one to a row, with the reveal", async () => {
  const { ExploreResults } = await load("../src/components/jobs/explore-results.tsx", {
    "react/jsx-runtime": runtime,
    "@/components/landing/reveal": { Reveal: "Reveal" },
    "./public-opportunity-card": { PublicOpportunityCard: "Card" },
    "./infinite-scroll": { InfiniteScrollTrigger: "Trigger", useInfiniteList: (items) => ({ items, loading: false, error: false, hasMore: true, loadNext: async () => {} }) },
  });
  const tree = ExploreResults({ initial: { items: [{ id: "a" }, { id: "b" }], page: 1, page_size: 30, total: 2 }, loadMore: async () => ({}) });
  const grid = nodes(tree).find((node) => node.type === "Reveal");
  assert.equal(grid.props.className, "grid gap-4 sm:grid-cols-2 lg:grid-cols-3");
  const cards = nodes(grid).filter((node) => node.type === "Card");
  assert.equal(cards.length, 2);
  assert.ok(cards.every((card) => card.props.compact === true));
  assert.ok(nodes(tree).some((node) => node.type === "Trigger"));
});

async function trigger({ observable = true, loading = false, error = false, hasMore = true, intersect = false } = {}) {
  const calls = [];
  const element = { closest: () => null };
  const react = {
    useCallback: (fn) => fn, useState: (value) => [value, () => {}],
    useRef: () => ({ current: element }),
    useEffect: (run) => { run(); },
    useSyncExternalStore: (_subscribe, client, server) => { assert.equal(server(), true, "the server assumes an observer"); return observable; },
  };
  const previous = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class { constructor(callback) { this.callback = callback; } observe() { if (intersect) this.callback([{ isIntersecting: true }]); } disconnect() {} };
  try {
    const { InfiniteScrollTrigger } = await load("../src/components/jobs/infinite-scroll.tsx", { react, "react/jsx-runtime": runtime, "@/components/ui/button": { Button: "Button" } });
    const tree = InfiniteScrollTrigger({ loading, error, hasMore, loadNext: async () => { calls.push("load"); } });
    return { tree, calls };
  } finally { globalThis.IntersectionObserver = previous; }
}
const buttons = (tree) => nodes(tree).filter((node) => node.type === "Button");

test("infinite scroll loads on its own with no button while the observer works", async () => {
  const idle = await trigger({ intersect: true });
  assert.deepEqual(idle.calls, ["load"], "reaching the end loads the next page");
  assert.equal(buttons(idle.tree).length, 0);
  const loading = await trigger({ loading: true });
  assert.equal(buttons(loading.tree).length, 0);
  const status = nodes(loading.tree).find((node) => node.props.role === "status");
  assert.equal(text(status), "Loading more opportunities…");
  const spinner = nodes(status).find((node) => node.type === "Spinner" || typeof node.type === "function");
  assert.ok(spinner, "a spinner sits next to the text");
  const svg = expand(spinner);
  assert.ok(svg.props.className.includes("motion-safe:animate-spin") && !/(^|\s)animate-spin/.test(svg.props.className), "it turns only when motion is allowed");
  assert.equal(svg.props["aria-hidden"], "true");
});

test("infinite scroll shows Try again after an error and Load more only without an observer", async () => {
  const failed = await trigger({ error: true });
  assert.deepEqual(buttons(failed.tree).map(text), ["Try again"]);
  assert.equal(nodes(failed.tree).find((node) => node.props.role === "alert").type, "p");
  const fallback = await trigger({ observable: false });
  assert.deepEqual(buttons(fallback.tree).map(text), ["Load more opportunities"]);
  assert.deepEqual(fallback.calls, [], "no observer, no automatic load");
  buttons(fallback.tree)[0].props.onClick();
  assert.deepEqual(fallback.calls, ["load"]);
  assert.equal((await trigger({ hasMore: false })).tree, null);
});

test("Jobs uses the same shared trigger, so it also loads without a button", async () => {
  const source = await readFile(new URL("../src/components/workspace/recommended-feed.tsx", import.meta.url), "utf8");
  assert.match(source, /import \{ InfiniteScrollTrigger[^}]*\} from "@\/components\/jobs\/infinite-scroll"/);
  assert.match(source, /<InfiniteScrollTrigger \{\.\.\.feed\} \/>/);
});

test("the mobile Filters button opens a bottom sheet form with Remote only and Show results, carrying the country along", async () => {
  const slots = [];
  let cursor = 0;
  const react = { useId: () => "sheet", useState(initial) { const slot = cursor++; if (!(slot in slots)) slots[slot] = initial; return [slots[slot], (next) => { slots[slot] = next; }]; } };
  const { ExploreFilterSheet } = await load("../src/components/explore/explore-filter-sheet.tsx", {
    react, "react/jsx-runtime": runtime, "next/link": link,
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/drawer": { Drawer: "Drawer" },
    "@/components/ui/icon": { Icon: "Icon" }, "@/lib/explore-filters": filtersModule,
  });
  const render = () => { cursor = 0; return ExploreFilterSheet({ filters: { search: "ml", type: "job", country: "FR", remote: true, sort: "deadline" }, activeCount: 2 }); };
  let tree = render();
  const button = buttons(tree)[0];
  assert.equal(text(button), "Filters2 active");
  assert.equal(button.props["aria-haspopup"], "dialog");
  assert.equal(button.props["aria-expanded"], false);
  assert.equal(button.props["aria-controls"], "sheet");
  let drawer = nodes(tree).find((node) => node.type === "Drawer");
  assert.deepEqual([drawer.props.open, drawer.props.size, drawer.props.title, drawer.props.id], [false, "sheet", "Filters", "sheet"]);
  button.props.onClick();
  tree = render();
  drawer = nodes(tree).find((node) => node.type === "Drawer");
  assert.equal(drawer.props.open, true);
  assert.equal(buttons(tree)[0].props["aria-expanded"], true);
  const form = nodes(drawer).find((node) => node.type === "form");
  assert.equal(form.props.action, "/explore");
  const fields = nodes(form).filter((node) => ["input", "Select", "select"].includes(node.type)).map((node) => [node.props.name, node.props.type, node.props.value ?? node.props.defaultValue ?? node.props.defaultChecked]);
  assert.deepEqual(fields, [["q", "hidden", "ml"], ["type", "hidden", "job"], ["country", "hidden", "FR"], ["sort", "hidden", "deadline"], ["remote", "checkbox", "1"]], "no country select; the country and the order ride along hidden");
  assert.equal(nodes(form).find((node) => node.props.name === "remote").props.defaultChecked, true, "a visible, labelled checkbox");
  assert.ok(buttons(form).some((node) => node.props.type === "submit" && text(node) === "Show results"));
  const clear = nodes(form).find((node) => node.type === "Link");
  assert.equal(clear.props.href, "/explore?sort=deadline", "Clear all keeps the order");
  drawer.props.onClose();
  assert.equal(nodes(render()).find((node) => node.type === "Drawer").props.open, false, "Escape and Close shut the sheet");
  cursor = 0;
  const quiet = ExploreFilterSheet({ filters: none, activeCount: 0 });
  assert.equal(text(buttons(quiet)[0]), "Filters", "no badge without filters");
});

test("the Drawer sheet size rises from the bottom, motion-safe, and keeps its Close button", async () => {
  const react = { useEffect() {}, useId: () => "id", useRef: (current) => ({ current }) };
  const { Drawer } = await load("../src/components/ui/drawer.tsx", { react, "react/jsx-runtime": runtime, "./button": { Button: "Button" } });
  const dialog = Drawer({ open: true, onClose() {}, title: "Filters", size: "sheet", children: "body" });
  assert.equal(dialog.type, "dialog");
  for (const name of ["bottom-0", "top-auto", "inset-x-0", "rounded-t-panel", "max-h-[85dvh]", "motion-safe:animate-sheet-up"]) assert.ok(dialog.props.className.split(" ").includes(name), name);
  assert.equal(buttons(dialog)[0].props["aria-label"], "Close Filters");
  const side = Drawer({ open: true, onClose() {}, title: "Menu", children: "body" });
  assert.ok(side.props.className.includes("rounded-l-panel"), "other drawers still open from the right");
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /--animate-sheet-up: sheet-up/);
  assert.match(css, /@keyframes sheet-up/);
});
