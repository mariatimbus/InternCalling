import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";
const employers = JSON.parse(await readFile(new URL("../../api/src/opportunity_api/ingestion/sources/employers.json", import.meta.url), "utf8"));

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    if (name.endsWith("/employers.json")) return { default: employers };
    assert.ok(name in dependencies, "unexpected import " + name);
    return dependencies[name];
  }, exports);
  return exports;
}

const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = (tree) => tree?.props ? [tree, ...[tree.props.children].flat(Infinity).flatMap(nodes)] : [];
const text = (tree) => [tree].flat(Infinity).map((node) => typeof node === "string" || typeof node === "number" ? String(node) : node?.props ? text(node.props.children) : "").join("");
const source = (file) => readFile(new URL(file, import.meta.url), "utf8");
const link = { default: "Link", __esModule: true };
const landingMap = await load("../src/lib/landing-map.ts");
const location = await load("../src/lib/location.ts", { "./landing-map": landingMap });
const opportunities = await load("../src/lib/opportunities.ts", { "./location": location });
const icon = { Icon: "Icon" };
const flagModule = await load("../src/components/ui/flag.tsx", { "react/jsx-runtime": runtime, "next/image": { default: "Image", __esModule: true }, "./icon": icon, "@/lib/location": location });

/** Postings shaped like the real catalog: native-language raw text, English city field, ISO country. */
const catalog = [
  { location: "Almelo, Overijssel, Nederland", city: "Almelo", country: "NL" },
  { location: "Amsterdam, Netherlands", city: "Amsterdam", country: "NL" },
  { location: "Amsterdam, North Holland, Netherlands", city: "Amsterdam", country: "NL" },
  { location: "Den Haag, Zuid-Holland, Nederland", city: "The Hague", country: "NL" },
  { location: "Den Haag, Zuid-Holland, Netherlands", city: "The Hague", country: "NL" },
  { location: "Paris, FR", city: "Paris", country: "FR" },
  { location: "Paris, France", city: "Paris", country: "FR" },
  { location: "Frankfurt am Main", city: "Frankfurt am Main", country: "DE" },
  { location: "Köln", city: "Cologne", country: "DE" },
  { location: "Cologne, Germany", city: "Cologne", country: "DE" },
  { location: "Cologne", city: "Cologne", country: "DE" },
  { location: "Homeoffice, Remote", city: "Homeoffice", country: null, is_remote: true },
];

test("the location reads City, Country in English from the city and the ISO code, and the raw text otherwise", () => {
  const { locationLabel } = location;
  assert.equal(locationLabel({ location: "Almelo, Overijssel, Nederland", city: "Almelo", country: "NL" }), "Almelo, Netherlands");
  assert.equal(locationLabel({ location: "Berlijn, Berlijn, Duitsland", city: "Berlin", country: "de" }), "Berlin, Germany", "case-insensitive code");
  assert.equal(locationLabel({ location: "Paris, France, Remote", city: "Paris", country: "FR", is_remote: true }), "Paris, France, Remote");
  assert.equal(locationLabel({ location: "33100, Nordrhein-Westfalen, Deutschland", city: null, country: "DE" }), "Germany", "country only");
  assert.equal(locationLabel({ location: "Munich HQ", city: "Munich HQ", country: null }), "Munich HQ", "city only");
  assert.equal(locationLabel({ location: "Zürich (Hybrid)", city: null, country: null }), "Zürich (Hybrid)", "without city and country: the raw text");
  assert.equal(locationLabel({ location: "  ", city: " ", country: "" }), "Location not specified");
  assert.equal(locationLabel({ location: null }, ""), "", "callers can ask for no fallback");
  assert.equal(locationLabel({ location: "Somewhere", city: null, country: "XX1" }), "Somewhere", "an invalid code is ignored");
});

test("one helper everywhere a location is shown: cards, the job page and the review queue", async () => {
  const card = opportunities.opportunitySummary({ id: "1", title: "Intern", organization: "Acme", opportunity_type: "internship", location: "Leiden, Zuid-Holland, Nederland", city: "Leiden", country: "NL" });
  assert.equal(card.location, "Leiden, Netherlands");
  assert.equal(card.country, "NL", "the card's flag");
  const remote = opportunities.opportunitySummary({ id: "2", title: "Intern", organization: "Acme", opportunity_type: "internship", location: "Remote", is_remote: true });
  assert.deepEqual([remote.location, remote.country], ["Remote", ""], "the raw text and no flag");
  for (const file of ["../src/components/jobs/opportunity-detail-view.tsx", "../src/app/(workspace)/review/page.tsx"]) {
    assert.match(await source(file), /locationLabel\((listing|item), ""\)/, file);
  }
  assert.doesNotMatch(await source("../src/components/jobs/opportunity-detail-view.tsx"), /\{listing\.location\}/, "the job page no longer prints the raw text");
});

test("flags exist only for the catalog's countries, copied from flag-icons with its MIT licence alongside", async () => {
  const files = await readdir(new URL("../public/flags/", import.meta.url));
  assert.deepEqual(files.filter((name) => name.endsWith(".svg")).sort(), location.FLAG_CODES.map((code) => code.toLowerCase() + ".svg").sort());
  assert.deepEqual([...location.FLAG_CODES], ["AT", "BE", "CH", "DE", "DK", "ES", "FI", "FR", "GB", "IE", "IT", "NL", "PL", "PT", "RO", "RS", "SE"]);
  const licence = await readFile(new URL("../public/flags/LICENSE", import.meta.url), "utf8");
  assert.match(licence, /The MIT License/);
  assert.match(licence, /Panayiotis Lipiridis/);
  for (const name of files.filter((file) => file.endsWith(".svg"))) {
    const svg = await readFile(new URL("../public/flags/" + name, import.meta.url), "utf8");
    assert.match(svg, /viewBox="0 0 640 480"/, name + " is the 4×3 version");
    assert.doesNotMatch(svg, /<script|on\w+=|href="http/i, name + " has no script or external reference");
  }
  const pkg = JSON.parse(await source("../package.json"));
  assert.ok(!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((name) => name.includes("flag")), "no new npm dependency");
  assert.equal(location.flagCode("nl"), "NL");
  assert.equal(location.flagCode("US"), null, "no local flag");
  assert.equal(location.flagCode(null), null);
});

test("the flag is a decorative 16×12 image with rounded corners and a thin outline, never an emoji", () => {
  const { Flag } = flagModule;
  const image = Flag({ code: "fi" });
  assert.equal(image.type, "Image");
  assert.deepEqual([image.props.src, image.props.alt, image.props["aria-hidden"], image.props.width, image.props.height, image.props.unoptimized], ["/flags/fi.svg", "", "true", 16, 12, true]);
  for (const name of ["h-3", "w-4", "rounded-[2px]", "ring-1", "ring-border"]) assert.ok(image.props.className.split(" ").includes(name), name);
  assert.equal(Flag({ code: "US" }), null);
  assert.equal(Flag({ code: null }), null);
});

test("PlaceIcon puts the flag in place of the pin, in the pin's own box; remote-only and countryless places keep the pin", () => {
  const { PlaceIcon } = flagModule;
  const flagged = PlaceIcon({ flag: "NL", className: "mt-px size-4" });
  assert.equal(flagged.type, "span");
  assert.equal(flagged.props["aria-hidden"], "true");
  assert.match(flagged.props.className, /mt-px size-4/);
  assert.ok(!nodes(flagged).some((node) => node.type === "Icon"), "no pin next to the flag");
  assert.equal(nodes(flagged).find((node) => node.type === flagModule.Flag).props.code, "NL");
  for (const flag of ["", null, "US"]) {
    const pin = PlaceIcon({ flag, className: "mt-px size-4" });
    assert.deepEqual([pin.type, pin.props.name, pin.props.className], ["Icon", "location", "mt-px size-4"], String(flag));
  }
  const { locationFlag } = location;
  assert.equal(locationFlag({ city: "Leiden", country: "NL" }), "NL");
  assert.equal(locationFlag({ city: "Espoo", country: "FI", is_remote: true }), "FI", "remote from a city keeps its flag");
  assert.equal(locationFlag({ city: null, country: "DE", is_remote: true }), null, "remote only: the pin");
  assert.equal(locationFlag({ city: "Paris", country: null }), null, "no country: the pin");
});

test("every card and header that showed a pin shows PlaceIcon, with the flag of its posting or company", async () => {
  const sites = {
    "../src/components/jobs/opportunity-card-content.tsx": /<PlaceIcon flag=\{job\.country\}/g,
    "../src/components/jobs/public-opportunity-card.tsx": /<PlaceIcon flag=\{job\.country\}/g,
    "../src/components/jobs/detail-panel.tsx": /<PlaceIcon flag=\{job\.country\}/g,
    "../src/components/jobs/opportunity-detail-view.tsx": /<PlaceIcon flag=\{locationFlag\(listing\)\}/g,
    "../src/components/companies/company-card.tsx": /<PlaceIcon flag=\{company\.countries\[0\]\}/g,
    "../src/components/companies/company-header.tsx": /<PlaceIcon flag=\{company\.countries\[0\]\}/g,
  };
  for (const [file, pattern] of Object.entries(sites)) {
    const code = await source(file);
    assert.ok(code.match(pattern)?.length >= 1, file);
    assert.doesNotMatch(code, /<Icon name="location"/, file + " has no pin left beside the flag");
  }
  assert.equal((await source("../src/components/jobs/opportunity-card-content.tsx")).match(/<PlaceIcon /g).length, 2, "compact and regular cards");
  for (const file of ["../src/components/landing/hero-map.tsx", "../src/app/(public)/explore/page.tsx", "../src/components/explore/explore-filter-sheet.tsx", "../src/components/ui/search-bar.tsx", "../src/components/jobs/location-combobox.tsx"]) {
    assert.doesNotMatch(await source(file), /components\/ui\/flag|<Flag /, file + ": no flags on the map, in selects or in the combobox");
  }
});

test("a public card shows the English label with its flag; a remote-only posting keeps the pin", async () => {
  const { PublicOpportunityCard } = await load("../src/components/jobs/public-opportunity-card.tsx", {
    "react/jsx-runtime": runtime, "next/link": link,
    "./opportunity-card-content": { OpportunityCardContent: "Content", opportunityCardClasses: () => "card" },
    "./company-avatar": { CompanyAvatar: "CompanyAvatar" }, "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": icon,
    "@/components/ui/flag": flagModule, "@/lib/opportunities": opportunities,
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null },
  });
  const base = { id: "a", title: "Intern", organization: "Acme", opportunity_type: "internship", url: "https://example.invalid", deadline: null, posted_at: null, skills: [], source: "test", description: null, is_active: true };
  const place = (card) => nodes(card).find((node) => node.type === flagModule.PlaceIcon);
  const dutch = PublicOpportunityCard({ opportunity: { ...base, location: "Almelo, Overijssel, Nederland", city: "Almelo", country: "NL" }, compact: true });
  assert.equal(place(dutch).props.flag, "NL");
  assert.match(text(dutch), /Almelo, Netherlands/);
  assert.doesNotMatch(text(dutch), /Nederland\b/);
  assert.equal(flagModule.PlaceIcon(place(dutch).props).type, "span", "rendered as the flag");
  const remote = PublicOpportunityCard({ opportunity: { ...base, location: "Remote", is_remote: true }, compact: true });
  assert.equal(flagModule.PlaceIcon(place(remote).props).props.name, "location", "remote only: the pin");
});

test("country pills carry their flag: Explore and Companies pills, and the landing pills on mobile", async () => {
  const { Pill } = await load("../src/components/explore/filter-controls.tsx", { "react/jsx-runtime": runtime, "next/link": link, "@/components/ui/field": { fieldControl: "control" }, "@/components/ui/icon": icon, "@/components/ui/flag": flagModule });
  const pill = Pill({ pill: { key: "NL", label: "Netherlands", n: 35, href: "/explore?country=NL", current: false, flag: "NL" } });
  const kids = pill.props.children.flat().filter(Boolean);
  assert.equal(kids[0].type, flagModule.Flag, "the flag comes first");
  assert.equal(kids[0].props.code, "NL");
  assert.equal(flagModule.Flag(kids[0].props).props["aria-hidden"], "true");
  const all = Pill({ pill: { key: "all", label: "All countries", n: 3, href: "/companies", current: true } });
  assert.equal(flagModule.Flag(all.props.children.flat().find((node) => node?.type === flagModule.Flag).props), null, "no flag on All countries");

  const explore = await load("../src/lib/explore-filters.ts", { "./opportunities": opportunities, "./landing-map": landingMap });
  const counts = { types: { internship: 3 }, countries: { NL: 2, FR: 1 }, remote: 0 };
  const filters = explore.readExploreFilters({});
  assert.deepEqual(explore.popularCountryPills(filters, counts).map(({ label, flag }) => [label, flag]), [["Netherlands", "NL"], ["France", "FR"]]);
  assert.ok(explore.typePills(filters, counts).every((entry) => !entry.flag), "type pills have none");

  const companiesSource = await source("../src/lib/companies.ts");
  assert.match(companiesSource, /current: query\.country === code, flag: code \}/, "company country pills carry their code");

  const { LandingHero } = await load("../src/components/landing/landing-hero.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/ui/icon": icon, "@/components/ui/flag": flagModule,
    "@/lib/landing-map": landingMap, "./hero-map": { HeroMap: "HeroMap" }, "./hero-stats": { HeroStats: "HeroStats" },
  });
  const hero = nodes(LandingHero({ counts, latest: null, openTotal: 3 }));
  const group = hero.find((node) => typeof node.type === "function" && node.type.name === "CountryPills");
  const pills = nodes(group.type(group.props)).filter((node) => node.type === "Link" && node.props.href?.includes("country="));
  assert.deepEqual(pills.map((node) => nodes(node).find((child) => child.type === flagModule.Flag)?.props.code), ["NL", "FR"]);
  assert.ok(pills.every((node) => /\bgap-2\b/.test(node.props.className)));
  assert.ok(!nodes(hero.find((node) => node.type === "HeroMap")).some((node) => node.type === flagModule.Flag), "no flags on the map");
});

test("location suggestions are real catalog places in English, each sending text the API's ILIKE filter matches", () => {
  const suggestions = location.buildLocationSuggestions(catalog);
  const find = (label) => suggestions.find((entry) => entry.label === label);
  assert.deepEqual(find("The Hague, Netherlands"), { label: "The Hague, Netherlands", value: "Den Haag", kind: "city", n: 2, aliases: ["The Hague"] }, "the raw spelling is what matches");
  assert.equal(find("Netherlands").value, "Netherlands");
  assert.equal(find("Netherlands").n, 3, "postings whose raw location contains it, as the API counts");
  assert.equal(find("France").value, "France", "never the code FR, which Frankfurt contains too");
  assert.equal(find("Cologne, Germany").value, "Cologne");
  assert.deepEqual(find("Cologne, Germany").aliases, ["Köln"]);
  assert.ok(!suggestions.some((entry) => /homeoffice|remote/i.test(entry.label)), "remote and home office are not places");
  for (const entry of suggestions) {
    const matched = catalog.filter((item) => item.location?.toLowerCase().includes(entry.value.toLowerCase())).length;
    assert.equal(entry.n, matched, entry.label + ": the count equals what location ILIKE '%value%' returns");
    assert.ok(entry.n > 0);
  }
  const api = readFile(new URL("../../api/src/opportunity_api/api/opportunities.py", import.meta.url), "utf8");
  return api.then((code) => assert.match(code, /Opportunity\.location\.ilike\(f"%\{location\}%"\)/, "the filter these values are built for"));
});

test("typing matches labels, values and native spellings; a chosen label is sent as its value", () => {
  const suggestions = location.buildLocationSuggestions(catalog);
  const labels = (typed) => location.matchLocationSuggestions(suggestions, typed).map(({ label }) => label);
  assert.deepEqual(labels("neth").slice(0, 1), ["Netherlands"], "the country first");
  assert.ok(labels("hague").includes("The Hague, Netherlands"));
  assert.ok(labels("den h").includes("The Hague, Netherlands"), "the raw spelling");
  assert.deepEqual(labels("köln"), ["Cologne, Germany"]);
  assert.deepEqual(labels("koln"), ["Cologne, Germany"], "accent-insensitive");
  assert.deepEqual(labels("zzz"), []);
  assert.ok(labels("").every((label) => suggestions.find((entry) => entry.label === label).kind === "country"), "empty: the largest countries");
  assert.ok(location.matchLocationSuggestions(Array.from({ length: 20 }, (_, i) => ({ label: "City " + i, value: "City " + i, kind: "city", n: 1, aliases: [] })), "city").length <= location.MAX_LOCATION_SUGGESTIONS);
  assert.equal(location.locationValue(suggestions, "the hague, netherlands "), "Den Haag");
  assert.equal(location.locationValue(suggestions, "Utrecht"), "Utrecht", "free text is sent as typed");
  assert.equal(location.locationText(suggestions, "den haag"), "The Hague, Netherlands");
  assert.equal(location.locationText(suggestions, "Utrecht"), "Utrecht");
});

function hooks() {
  let slots = [], cursor = 0;
  return {
    react: { useId: () => "loc", useState(initial) { const slot = cursor++; if (!(slot in slots)) slots[slot] = initial; return [slots[slot], (next) => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }]; } },
    reset() { cursor = 0; },
  };
}

test("the Location combobox follows the ARIA pattern: listbox of real places with counts, arrows, Enter and Escape", async () => {
  const h = hooks();
  const field = await load("../src/components/ui/field.tsx", { "react/jsx-runtime": runtime });
  const { LocationCombobox } = await load("../src/components/jobs/location-combobox.tsx", { react: h.react, "react/jsx-runtime": runtime, "@/components/ui/field": field, "@/lib/location": location });
  const suggestions = location.buildLocationSuggestions(catalog);
  let value = "";
  const changes = [];
  const render = () => { h.reset(); return nodes(field.Field(LocationCombobox({ suggestions, value, onChange: (next) => { value = next; changes.push(next); } }).props)); };
  const input = () => render().find((node) => node.type === "input").props;
  const list = () => render().find((node) => node.props.role === "listbox");
  const key = (name) => { const event = { key: name, nativeEvent: { isComposing: false }, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } }; input().onKeyDown(event); return event; };

  assert.equal(render().find((node) => node.type === "label").props.children, "Location");
  assert.deepEqual([input().role, input()["aria-autocomplete"], input()["aria-controls"], input()["aria-expanded"]], ["combobox", "list", list().props.id, false]);
  assert.equal(list().props.hidden, true);
  input().onFocus();
  assert.equal(input()["aria-expanded"], true);
  input().onChange({ target: { value: "hague" } });
  assert.deepEqual(changes, ["hague"]);
  const options = nodes(list()).filter((node) => node.props.role === "option");
  assert.deepEqual(options.map((node) => text(node)), ["The Hague, Netherlands, city2 postings"]);
  assert.match(options[0].props.className, /min-h-11/, "44px rows");

  assert.equal(key("ArrowDown").prevented, true);
  assert.equal(input()["aria-activedescendant"], options[0].props.id);
  assert.equal(nodes(list()).find((node) => node.props.role === "option").props["aria-selected"], true);
  const enter = key("Enter");
  assert.equal(enter.prevented, true, "Enter picks instead of submitting the filters");
  assert.equal(value, "The Hague, Netherlands");
  assert.equal(input()["aria-expanded"], false);

  input().onChange({ target: { value: "a" } });
  assert.ok(nodes(list()).filter((node) => node.props.role === "option").length > 1);
  key("ArrowUp");
  const last = nodes(list()).filter((node) => node.props.role === "option").at(-1);
  assert.equal(input()["aria-activedescendant"], last.props.id, "ArrowUp wraps to the last place");
  const escape = key("Escape");
  assert.deepEqual([escape.prevented, escape.stopped, input()["aria-expanded"]], [true, true, false], "Escape closes the list, not the drawer");
  assert.equal(key("Escape").stopped, false, "a second Escape reaches the drawer");

  input().onFocus();
  const pick = nodes(list()).find((node) => node.props.role === "option" && text(node).startsWith("Netherlands"));
  let blurred = false;
  pick.props.onPointerDown({ preventDefault() { blurred = true; } });
  assert.equal(blurred, true, "pressing an option keeps the focus in the field");
  pick.props.onClick();
  assert.equal(value, "Netherlands");
  assert.match(await source("../src/components/jobs/location-combobox.tsx"), /TODO\(api\): replace with a select of countries once \/opportunities\/recommended accepts a `country` parameter/);
});

test("Jobs sends the matching value for a chosen place and shows its English label in the chip and the field", async () => {
  const h = hooks();
  const history = [];
  const { JobsSearch } = await load("../src/components/jobs/jobs-search.tsx", {
    react: { ...h.react, useId: () => "jobs" }, "react/jsx-runtime": runtime, "next/navigation": { useRouter: () => ({ push: (url) => history.push(url) }) },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/icon": icon,
    "@/components/ui/select": { Select: "Select" }, "@/components/ui/search-bar": { SearchBar: "SearchBar", SEARCH_BAR_HEIGHT: "h-search" },
    "@/lib/location": location, "./location-combobox": { LocationCombobox: "LocationCombobox" },
  });
  const locations = location.buildLocationSuggestions(catalog);
  const empty = { location: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "" };
  const render = (applied) => { h.reset(); return nodes(JobsSearch({ search: "", applied, navigationKey: "/jobs", locations })); };
  let tree = render(empty);
  tree.find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  tree = render(empty);
  const combobox = tree.find((node) => node.type === "LocationCombobox");
  assert.equal(combobox.props.suggestions, locations, "the page's list, no request per key");
  combobox.props.onChange("The Hague, Netherlands");
  tree = render(empty);
  tree.find((node) => node.type === "form" && node.props.id).props.onSubmit({ preventDefault() {} });
  assert.equal(history.at(-1), "/jobs?location=Den+Haag");

  const applied = { ...empty, location: "Den Haag" };
  tree = render(applied);
  const chip = tree.find((node) => node.props["aria-label"]?.startsWith("Remove location filter"));
  assert.equal(chip.props["aria-label"], "Remove location filter: The Hague, Netherlands");
  tree.find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  assert.equal(render(applied).find((node) => node.type === "LocationCombobox").props.value, "The Hague, Netherlands");

  const listing = await source("../src/app/(workspace)/jobs/jobs-listing.tsx");
  assert.match(listing, /view === "recommended" \? getCatalogLocations\(kind\) : null/);
  assert.match(listing, /locations=\{locations\}/);
  const server = await source("../src/lib/catalog-locations.ts");
  assert.match(server, /import \{ readCatalog \} from "\.\/companies";/, "the catalog read Companies already uses");
});

test("catalog locations count only unexpired postings of the page's type", async () => {
  const items = [
    { location: "Paris, France", city: "Paris", country: "FR", opportunity_type: "internship", deadline: null },
    { location: "Lyon, France", city: "Lyon", country: "FR", opportunity_type: "internship", deadline: "2020-01-01T00:00:00Z" },
    { location: "Berlin, Germany", city: "Berlin", country: "DE", opportunity_type: "early_career", deadline: null },
  ];
  const { getCatalogLocations } = await load("../src/lib/catalog-locations.ts", {
    "server-only": {}, react: { cache: (fn) => fn }, "./companies": { readCatalog: async () => ({ items }) }, "./location": location,
  });
  const now = Date.parse("2026-12-12T00:00:00Z");
  assert.deepEqual((await getCatalogLocations("internship", now)).map(({ label, n }) => [label, n]), [["France", 1], ["Paris, France", 1]]);
  assert.deepEqual((await getCatalogLocations("early_career", now)).map(({ label }) => label), ["Berlin, Germany", "Germany"]);
});
