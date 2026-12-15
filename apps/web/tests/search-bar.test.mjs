import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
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
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");
const classes = (node) => (node.props.className ?? "").split(/\s+/);
/** The direct element children of a node, looking through fragments. */
const children = (node) => [node.props.children].flat(Infinity).flatMap((child) => !child || typeof child !== "object" ? [] : child.type === "Fragment" ? children(child) : [child]);

const searchBar = await load("../src/components/ui/search-bar.tsx", { "react/jsx-runtime": runtime, "@/components/ui/icon": { Icon: "Icon" } });
const { SearchBar, SEARCH_BAR_HEIGHT, searchBarFormId } = searchBar;
const withCountry = () => SearchBar({ action: "/explore", id: "explore-search", label: "Search opportunities", defaultValue: "rust",
  country: { id: "explore-country", defaultValue: "DE", options: [{ value: "DE", label: "Germany (60)" }, { value: "FR", label: "France (50)" }] },
  hidden: jsx("input", { type: "hidden", name: "type", value: "job" }), formProps: { role: "search" } });

test("variant A: one pill outline with the search zone, a divider, the country zone and Search at the end", () => {
  const form = withCountry();
  assert.equal(form.type, "form");
  assert.equal(form.props.action, "/explore");
  assert.equal(form.props.method, undefined, "GET, works without JavaScript");
  assert.equal(form.props.id, "explore-search-form");
  assert.equal(form.props.role, "search");
  for (const name of ["flex", "flex-col", "sm:flex-row", "sm:items-center", "sm:rounded-full", "border", "border-border", "bg-surface", SEARCH_BAR_HEIGHT]) assert.ok(classes(form).includes(name), name);
  for (const name of ["focus-within:border-focus", "focus-within:ring-4", "focus-within:ring-focus/20"]) assert.ok(classes(form).includes(name), "the whole bar takes focus: " + name);
  const [zone, divider, countryZone, hidden, button] = children(form);
  assert.deepEqual([nodes(zone).find((node) => node.type === "Icon").props.name, nodes(zone).find((node) => node.type === "input").props.name], ["search", "q"]);
  assert.equal(divider.props["aria-hidden"], "true");
  assert.ok(classes(divider).includes("sm:w-px") && classes(divider).includes("sm:h-6"), "a thin vertical divider from 640px");
  assert.equal(nodes(countryZone).find((node) => node.type === "Icon").props.name, "location");
  assert.deepEqual([hidden.props.name, hidden.props.value], ["type", "job"]);
  assert.equal(button.type, "button");
  assert.equal(button.props.type, "submit");
  assert.equal(text(button), "Search");
  for (const name of ["bg-primary", "rounded-full", "min-h-11", "w-full", "sm:w-auto"]) assert.ok(classes(button).includes(name), "Search: " + name);
});

test("the input and the select have accessible labels and keep their GET names and values", () => {
  const form = withCountry();
  const labels = nodes(form).filter((node) => node.type === "label");
  assert.deepEqual(labels.map((node) => [node.props.htmlFor, text(node), node.props.className]), [["explore-search", "Search opportunities", "sr-only"], ["explore-country", "Country", "sr-only"]]);
  const input = nodes(form).find((node) => node.type === "input" && node.props.type === "search");
  assert.deepEqual([input.props.id, input.props.name, input.props.defaultValue, input.props.maxLength, input.props.placeholder], ["explore-search", "q", "rust", 200, "Role, company or skill"]);
  const select = nodes(form).find((node) => node.type === "select");
  assert.deepEqual([select.props.id, select.props.name, select.props.defaultValue], ["explore-country", "country", "DE"]);
  assert.deepEqual(nodes(select).filter((node) => node.type === "option").map((node) => [node.props.value, text(node)]), [["", "All countries"], ["DE", "Germany (60)"], ["FR", "France (50)"]]);
  for (const control of [input, select]) assert.ok(classes(control).includes("min-h-11"), "44px targets");
  assert.ok(nodes(form).filter((node) => node.type === "Icon").every((icon) => !icon.props["aria-label"]), "icons are decorative");
});

test("without a country there is no divider and no select: the search zone and Search only", () => {
  const form = SearchBar({ action: "/jobs", id: "jobs-search", label: "Search opportunities" });
  assert.equal(children(form).length, 2);
  assert.ok(!nodes(form).some((node) => node.type === "select" || node.props["aria-hidden"] === "true"));
  assert.equal(searchBarFormId("jobs-search"), "jobs-search-form");
});

test("a controlled input (the Jobs combobox) gets its props and no defaultValue; children render in the search zone", () => {
  const onChange = () => {};
  const form = SearchBar({ action: "/jobs", id: "s", label: "Search opportunities", defaultValue: "ignored",
    inputProps: { role: "combobox", value: "data", onChange, "aria-expanded": true }, children: jsx("ul", { role: "listbox" }) });
  const input = nodes(form).find((node) => node.type === "input");
  assert.deepEqual([input.props.role, input.props.value, input.props.onChange, input.props["aria-expanded"], "defaultValue" in input.props], ["combobox", "data", onChange, true, false]);
  const zone = children(form)[0];
  assert.ok(classes(zone).includes("relative"), "the suggestion list is positioned against the search zone");
  assert.ok(nodes(zone).some((node) => node.props.role === "listbox"));
});

test("width bug: only the search zone grows, the country zone has a fixed width, and no control mixes w-full with a fixed width", () => {
  const form = withCountry();
  const [zone, , countryZone] = children(form);
  for (const name of ["flex-1", "min-w-0"]) assert.ok(classes(zone).includes(name), "search zone: " + name);
  for (const name of ["shrink-0", "sm:w-56"]) assert.ok(classes(countryZone).includes(name), "country zone: " + name);
  assert.ok(!classes(countryZone).includes("flex-1"), "the country zone never takes the free space");
  const select = nodes(countryZone).find((node) => node.type === "select");
  assert.ok(classes(select).includes("w-full") && !classes(select).some((name) => /^w-\d+$/.test(name)), "the select fills its own zone only");
  assert.ok(children(form).every((child) => child.type !== "select" && child.type !== "input" || child.props.type === "hidden"), "no control is a direct flex sibling of the search zone");
});

test("no page combines the w-full field class with a fixed width (the cause of the 70px field)", async () => {
  // fieldControl carries w-full; adding w-56 on top left the browser to pick one, and w-full made the select take the row.
  const files = ["../src/app/(public)/explore/page.tsx", "../src/components/companies/company-directory.tsx", "../src/components/jobs/jobs-search.tsx", "../src/components/explore/explore-filter-sheet.tsx"];
  for (const file of files) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\$\{fieldControl\}[^`]*\s(?<![a-z]:)w-\d+/, file);
  }
});

test("Explore, Companies and Jobs all use the shared bar; only Explore has the country zone", async () => {
  const explore = await readFile(new URL("../src/app/(public)/explore/page.tsx", import.meta.url), "utf8");
  assert.match(explore, /<SearchBar action="\/explore" id="explore-search"[^]*?country=\{\{ id: "explore-country"/);
  assert.equal(explore.match(/<SearchBar /g).length, 1, "one bar at every width, not a desktop and a mobile copy");
  const companies = await readFile(new URL("../src/components/companies/company-directory.tsx", import.meta.url), "utf8");
  assert.match(companies, /<SearchBar action=\{base\} id="company-search"/);
  assert.doesNotMatch(companies.slice(companies.indexOf("<SearchBar"), companies.indexOf("/>", companies.indexOf("<SearchBar"))), /country=\{/, "Companies filters countries with pills");
  const jobs = await readFile(new URL("../src/components/jobs/jobs-search.tsx", import.meta.url), "utf8");
  assert.match(jobs, /<SearchBar action=\{basePath\}/);
  assert.doesNotMatch(jobs.slice(jobs.indexOf("<SearchBar"), jobs.indexOf("</SearchBar>")), /country=\{/, "Jobs has no country");
  // No other page-level search field (a visible input named q) is left: only hidden q inputs that carry the keyword.
  const walk = async (dir) => (await Promise.all((await readdir(new URL(dir, import.meta.url), { withFileTypes: true }))
    .map((entry) => entry.isDirectory() ? walk(dir + entry.name + "/") : entry.name.endsWith(".tsx") ? [dir + entry.name] : []))).flat();
  const { access } = await import("node:fs/promises");
  await assert.rejects(access(new URL("../src/components/jobs/filter-bar.tsx", import.meta.url)), undefined, "the unused Jobs filter bar is removed");
  for (const file of await walk("../src/")) {
    if (file.endsWith("ui/search-bar.tsx")) continue;
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /SearchInput|<input(?![^>]*type="hidden")[^>]*name="q"|<Input[^>]*name="q"/, file);
  }
});

test("Jobs keeps Filters beside the bar, outside it, at the same height", async () => {
  const states = [];
  let cursor = 0, id = 0;
  const { JobsSearch } = await load("../src/components/jobs/jobs-search.tsx", {
    react: { useId: () => "jobs-" + ++id, useState: (value) => { const slot = cursor++; if (!(slot in states)) states[slot] = value; return [states[slot], (next) => { states[slot] = next; }]; } },
    "react/jsx-runtime": runtime, "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/icon": { Icon: "Icon" },
    "@/components/ui/input": { Input: "Input" }, "@/components/ui/select": { Select: "Select" }, "@/components/ui/search-bar": searchBar,
    "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }), "./location-combobox": { LocationCombobox: "LocationCombobox" },
  });
  const tree = JobsSearch({ search: "data", navigationKey: "/jobs", applied: { location: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "" } });
  const row = nodes(tree).filter((node) => node.type === "div" && nodes(node).some((child) => child.type === SearchBar)).at(-1);
  for (const name of ["flex", "flex-col", "sm:flex-row", "sm:items-center"]) assert.ok(classes(row).includes(name), name);
  const [bar, filters] = children(row);
  assert.equal(bar.type, SearchBar);
  assert.equal(bar.props.country, undefined);
  assert.equal(bar.props.inputProps.role, "combobox");
  assert.equal(bar.props.inputProps.value, "data");
  assert.ok(classes(bar).length && bar.props.className.includes("sm:flex-1"));
  assert.equal(filters.type, "Button");
  assert.ok(text(filters).includes("Filters"));
  assert.ok(classes(filters).includes(SEARCH_BAR_HEIGHT), "Filters has the bar's height");
  const rendered = SearchBar(bar.props);
  assert.equal(rendered.props.action, "/jobs", "GET /jobs?q= without JavaScript");
  assert.equal(typeof rendered.props.onSubmit, "function", "with JavaScript the router keeps the suggestions flow");
});
