import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";
import employers from "../../api/src/opportunity_api/ingestion/sources/employers.json" with { type: "json" };

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    if (name.endsWith("/employers.json")) return { default: employers, __esModule: true };
    assert.ok(name in dependencies, "unexpected import " + name);
    return dependencies[name];
  }, exports);
  return exports;
}

const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const expand = (tree) => {
  if (Array.isArray(tree)) return tree.map(expand);
  if (!tree || typeof tree !== "object") return tree;
  if (typeof tree.type === "function") return expand(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: expand(tree.props.children) } };
};
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" || typeof child === "number" ? String(child) : child && typeof child === "object" ? text(child) : "").join("");
const link = { default: "Link", __esModule: true };

const slugs = await load("../src/lib/company-slug.ts");
const companyLogo = await load("../src/lib/company-logo.ts");
const organizationLogo = await load("../src/lib/organization-logo.ts", { "./company-logo": companyLogo });
const opportunities = await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) });
const landingMap = await load("../src/lib/landing-map.ts");

const day = 86400000;
const now = Date.now();
const iso = (daysAgo) => new Date(now - daysAgo * day).toISOString();
let id = 0;
const posting = (organization, extra = {}) => ({ id: `id-${++id}`, title: `Role ${id}`, description: null, organization, location: null, url: "https://example.invalid", deadline: null,
  posted_at: iso(3), opportunity_type: "internship", is_active: true, skills: [], source: "fixture", company_domain: null, country: null, city: null, ...extra });

const sameOrganization = (a, b) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** What GET /opportunities/organizations returns for these postings (apps/api list_organizations), for the fakes below. */
function organizationsOf(items) {
  const groups = new Map();
  for (const item of items) {
    const key = (item.organization ?? "").trim().toLowerCase();
    if (key) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const byCount = (values) => { const counts = new Map(); for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1); return [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value); };
  return [...groups.values()].map((postings) => ({
    name: postings[0].organization.trim(), roles: postings.length,
    countries: byCount(postings.map((item) => item.country)), cities: byCount(postings.map((item) => item.city)),
    latest_posted_at: postings.map((item) => item.posted_at).filter(Boolean).sort().at(-1) ?? null,
    company_domain: postings.map((item) => item.company_domain).find(Boolean) ?? null,
  })).sort((a, b) => b.roles - a.roles || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

/**
 * lib/companies.ts over a fake API: /organizations from `items`, and /opportunities?organization= matching exactly
 * (trim and case-insensitive), as the API does. `calls` records every request.
 */
async function companiesLib(items, { fail = false } = {}) {
  const calls = [];
  const lib = await load("../src/lib/companies.ts", {
    "server-only": {}, react: { cache: (fn) => fn },
    "./api/catalog": {
      getPublicOrganizations: async () => { calls.push(["organizations"]); if (fail) throw new Error("down"); return organizationsOf(items); },
      getPublicCatalog: async ({ organization, page, pageSize }) => {
        calls.push(["opportunities", organization, page, pageSize]);
        if (fail) throw new Error("down");
        const own = items.filter((item) => sameOrganization(item.organization, organization));
        return { items: own.slice((page - 1) * pageSize, page * pageSize), page, page_size: pageSize, total: own.length };
      },
    },
    "./company-logo": companyLogo, "./company-slug": slugs, "./explore-filters": {}, "./landing-map": landingMap,
    "./opportunities": opportunities, "./organization-logo": organizationLogo,
  });
  return { lib, calls, pages: calls };
}

test("slugs are lowercase, accent-free and hyphenated; keys ignore case and spacing", () => {
  assert.equal(slugs.companySlug("Société Générale"), "societe-generale");
  assert.equal(slugs.companySlug("  Charles River   Associates "), "charles-river-associates");
  assert.equal(slugs.companySlug("Quantum-Systems GmbH & Co."), "quantum-systems-gmbh-co");
  assert.equal(slugs.companySlug("Münster Straße"), "munster-strasse");
  assert.equal(slugs.companySlug("Ştiinţă și Tehnică"), "stiinta-si-tehnica");
  assert.equal(slugs.companySlug("---"), "");
  assert.equal(slugs.companyKey(" GORNATION "), slugs.companyKey("Gornation"));
  assert.equal(slugs.companyHref("Akur8"), "/companies/akur8");
  assert.equal(slugs.companyHref(null), null);
  assert.equal(slugs.companyHref("!!!"), null, "no slug, no link");
});

test("the directory comes from /organizations: names, slugs, roles, places, latest date and verified domains", async () => {
  const { lib, calls } = await companiesLib([]);
  const summary = (name, roles, extra = {}) => ({ name, roles, countries: [], cities: [], latest_posted_at: null, company_domain: null, ...extra });
  const companies = lib.companiesFromOrganizations([
    summary("Sierra", 1, { countries: ["GB"], cities: ["London"], company_domain: "sierra.ai" }),
    summary("Akur8", 3, { countries: ["FR", "GB"], cities: ["Paris", "London"], latest_posted_at: iso(1) }),
    summary("Société Générale", 1), summary("!!!", 4), summary("   ", 2), summary("Bad Domain", 1, { company_domain: "not a domain" }),
  ]);
  assert.deepEqual(companies.map((company) => [company.name, company.slug, company.roles]),
    [["Akur8", "akur8", 3], ["Bad Domain", "bad-domain", 1], ["Sierra", "sierra", 1], ["Société Générale", "societe-generale", 1]], "most roles, then name; names without a slug are left out");
  const akur8 = companies[0];
  assert.equal(akur8.key, "akur8");
  assert.deepEqual(akur8.countries, ["FR", "GB"]);
  assert.deepEqual(akur8.cities, ["Paris", "London"]);
  assert.equal(akur8.latestPostedAt, iso(1));
  assert.equal(akur8.domain, null, "no domain is invented");
  assert.equal(companies.find((company) => company.name === "Sierra").domain, "sierra.ai");
  assert.equal(companies.find((company) => company.name === "Sierra").logoUrl, "/company-logos/sierra.ai.png");
  assert.equal(companies.find((company) => company.name === "Bad Domain").domain, null, "an unusable domain is dropped");
  assert.equal(lib.companyPlaces(akur8), "Paris, London");
  assert.equal(lib.companyPlaces({ cities: [], countries: ["DE"] }), "Germany");
  assert.equal(lib.companyPlaces({ cities: ["A", "B", "C"], countries: [] }), "A, B +1 more");
  assert.equal(lib.latestPostingLabel(iso(0)), "Today");
  assert.equal(lib.latestPostingLabel(null), "Not stated");
  assert.deepEqual(calls, [], "mapping makes no request");
});

test("two names with the same slug get distinct slugs, in the directory's order", async () => {
  const { lib } = await companiesLib([]);
  const companies = lib.companiesFromOrganizations([{ name: "Cafe Nord", roles: 1, countries: [], cities: [], latest_posted_at: null, company_domain: null },
    { name: "Café Nord", roles: 2, countries: [], cities: [], latest_posted_at: null, company_domain: null }]);
  assert.deepEqual(companies.map((company) => [company.name, company.slug]), [["Café Nord", "cafe-nord"], ["Cafe Nord", "cafe-nord-2"]]);
});

test("the directory is one /organizations request, and a company's postings are read with organization=, 100 a page", async () => {
  const many = [...Array.from({ length: 250 }, () => posting("Big Co")), posting("Small")];
  const { lib, calls } = await companiesLib(many);
  const { companies } = await lib.getCompanyDirectory();
  assert.deepEqual(calls, [["organizations"]], "no catalog pages, no page cap");
  assert.deepEqual(companies.map((company) => [company.name, company.roles]), [["Big Co", 250], ["Small", 1]]);
  calls.length = 0;
  const postings = await lib.getCompanyPostings(companies[0]);
  assert.equal(postings.length, 250);
  assert.deepEqual(calls, [["opportunities", "Big Co", 1, 100], ["opportunities", "Big Co", 2, 100], ["opportunities", "Big Co", 3, 100]]);
  assert.equal(lib.COMPANY_POSTINGS_PAGE_SIZE, 100);
  const source = await readFile(new URL("../src/lib/companies.ts", import.meta.url), "utf8");
  assert.match(source, /^import "server-only";/, "server-only");
  assert.doesNotMatch(source, /TODO\(api\)|readCatalog|MAX_COMPANY_CATALOG_PAGES/, "the temporary catalog read is gone");
  const catalog = await readFile(new URL("../src/lib/api/catalog.ts", import.meta.url), "utf8");
  assert.match(catalog, /export async function getPublicOrganizations\(\)[\s\S]*?"\/api\/v1\/opportunities\/organizations", \{ authentication: "none" \}/, "a public, cached read");
  const client = await readFile(new URL("../src/lib/api/client.ts", import.meta.url), "utf8");
  assert.match(client, /PUBLIC_REVALIDATE_SECONDS = 3600/, "public reads keep the one-hour cache");
});

test("a company page's postings match its organization exactly (on the API) and unknown slugs are null", async () => {
  const items = [posting("Sierra"), posting(" sierra "), posting("Sierra AI"), posting("Sierras")];
  const { lib } = await companiesLib(items);
  const sierra = await lib.getCompany("sierra");
  assert.equal(sierra.roles, 2);
  assert.deepEqual((await lib.getCompanyPostings(sierra)).map((job) => job.id), [items[0].id, items[1].id]);
  assert.equal((await lib.getCompany("sierra-ai")).roles, 1);
  assert.equal(await lib.getCompany("nobody"), null);
  assert.equal(await lib.getCompany("../etc"), null);
});

test("a student's own list of a company's roles gives the header's figures", async () => {
  const { lib } = await companiesLib([]);
  assert.deepEqual(lib.companyFigures([
    { country: "GB", city: "London", posted_at: iso(3) }, { country: "FR", city: "paris", posted_at: iso(1) }, { country: "GB", city: "London", posted_at: null },
  ]), { roles: 3, countries: ["GB", "FR"], cities: ["London", "paris"], latestPostedAt: iso(1) });
  assert.deepEqual(lib.companyFigures([]), { roles: 0, countries: [], cities: [], latestPostedAt: null });
});

test("search, sort and country come from query params and build /companies links, for visitors and students", async () => {
  const { lib } = await companiesLib([]);
  const companies = lib.companiesFromOrganizations(organizationsOf([
    posting("Zeta", { country: "DE", posted_at: iso(9) }), posting("Zeta", { country: "DE", posted_at: iso(9) }), posting("Zeta", { country: "FR", posted_at: iso(9) }),
    posting("Équipe", { country: "FR", posted_at: iso(0) }), posting("Alpha", { country: "DE", posted_at: iso(4) }), posting("Alpha", { country: "DE", posted_at: iso(4) }),
  ]));
  const names = (query, matches) => lib.filterCompanies(companies, { q: "", sort: "roles", country: "", ...query }, matches).map((company) => company.name);
  assert.deepEqual(names({}), ["Zeta", "Alpha", "Équipe"]);
  assert.deepEqual(names({ sort: "name" }), ["Alpha", "Équipe", "Zeta"]);
  assert.deepEqual(names({ sort: "recent" }), ["Équipe", "Alpha", "Zeta"]);
  assert.deepEqual(names({ country: "FR" }), ["Zeta", "Équipe"]);
  assert.deepEqual(names({ q: "equ" }), ["Équipe"], "accents ignored");
  const matches = new Map([["alpha", { best: 81, roles: 1, notEligible: 0 }], ["équipe", { best: 81, roles: 2, notEligible: 0 }], ["zeta", { best: null, roles: 3, notEligible: 0 }]]);
  assert.deepEqual(names({ sort: "match" }, matches), ["Équipe", "Alpha", "Zeta"], "best score, then open roles; unscored last");
  assert.deepEqual(lib.readCompanyQuery({ q: "ab", sort: "bogus", country: "fr" }), { q: "ab", sort: "roles", country: "", personal: false });
  assert.deepEqual(lib.readCompanyQuery({ sort: "match" }), { q: "", sort: "roles", country: "", personal: false }, "no match sort for visitors");
  assert.deepEqual(lib.readCompanyQuery({}, true), { q: "", sort: "match", country: "", personal: true }, "students default to Best match for you");
  assert.deepEqual(lib.companySorts(true).map(({ label }) => label), ["Best match for you", "Most open roles", "Name A–Z", "Posted most recently"]);
  assert.deepEqual(lib.companySorts().map(({ label }) => label), ["Most open roles", "Name A–Z", "Posted most recently"]);
  const query = { q: "ze", sort: "name", country: "", personal: false };
  assert.equal(lib.companiesHref(query, { country: "DE" }), "/companies?q=ze&sort=name&country=DE");
  assert.equal(lib.companiesHref({ q: "", sort: "roles", country: "", personal: false }), "/companies");
  assert.equal(lib.companiesHref({ q: "", sort: "match", country: "FR", personal: true }), "/companies?country=FR");
  assert.equal(lib.companiesHref({ q: "", sort: "roles", country: "", personal: true }), "/companies?sort=roles");
  const pills = lib.companyCountryPills(companies, { ...query, country: "FR" });
  assert.deepEqual(pills.map((pill) => [pill.label, pill.n, pill.current]), [["All countries", 3, false], ["France", 2, true], ["Germany", 2, false]]);
  assert.equal(pills[1].href, "/companies?q=ze&sort=name", "the selected country clears itself");
});

/** Renders a server tree, awaiting async components (the signed-in company view is one). */
async function render(tree) {
  if (tree instanceof Promise) return render(await tree);
  if (Array.isArray(tree)) return Promise.all(tree.map(render));
  if (!tree || typeof tree !== "object") return tree;
  if (typeof tree.type === "function") return render(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: await render(tree.props.children) } };
}

const searchBar = await load("../src/components/ui/search-bar.tsx", { "react/jsx-runtime": runtime, "@/components/ui/icon": { Icon: "Icon" } });
/** The shared company components, built on a lib over a fake catalog. */
async function ui(lib) {
  const card = await load("../src/components/companies/company-card.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" },
    "@/components/jobs/public-opportunity-card": { liftOnHover: "LIFT" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "@/lib/companies": lib, "@/lib/opportunities": opportunities,
  });
  const header = await load("../src/components/companies/company-header.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" },
    "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/companies": lib, "./company-card": card,
  });
  const directory = await load("../src/components/companies/company-directory.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/explore/filter-controls": { Pill: "Pill" }, "@/components/ui/search-bar": searchBar,
    "@/components/landing/reveal": { Reveal: "Reveal" }, "@/components/ui/field": { fieldControl: "control" },
    "@/lib/companies": lib, "./company-card": card,
  });
  return { card, header, directory };
}
const directoryItems = () => [posting("Akur8", { country: "FR", city: "Paris" }), posting("Akur8", { country: "FR" }), posting("Sierra", { country: "GB", company_domain: "sierra.ai" })];

/** A fake API: recommendations per type (paged; `organization` matches exactly, as on the API) and the tracker. */
function fakeApi(byType, { fail = false } = {}) {
  const calls = [];
  return { calls, async request(path) {
    calls.push(path);
    if (path === "/api/v1/applications") return { items: [], total: 0 };
    const url = new URL(path, "http://api.invalid");
    assert.equal(url.pathname, "/api/v1/opportunities/recommended");
    assert.equal(url.searchParams.get("include_ineligible"), "true");
    if (fail) throw new Error("down");
    assert.equal(url.searchParams.get("search"), null, "companies are never searched by name");
    const organization = url.searchParams.get("organization");
    const all = (byType[url.searchParams.get("opportunity_type")] ?? []).filter((item) => organization === null || sameOrganization(item.opportunity.organization, organization));
    const page = Number(url.searchParams.get("page")), size = Number(url.searchParams.get("page_size"));
    return { items: all.slice((page - 1) * size, page * size), page, page_size: size, total: all.length };
  } };
}
const recommendation = (organization, score, status = "eligible", type = "internship", extra = {}) => {
  const opportunity = posting(organization, { opportunity_type: type, ...extra });
  return { opportunity, match: { score, eligibility: status, components: {}, reasons: [] }, eligibility: { status, reasons: [] } };
};
const matchesLib = await load("../src/lib/company-matches.ts", { "server-only": {}, "./company-slug": slugs });
let skills = [{ id: "s", name: "Python" }];

/** Both /companies pages over a fake catalog, for a visitor (viewer null) or a signed-in student (viewer with an api). */
async function companyPages(items, { viewer = null, fail = false } = {}) {
  const { lib, pages } = await companiesLib(items, { fail });
  const { header, directory } = await ui(lib);
  const common = { "react/jsx-runtime": runtime, "next/link": link, "@/lib/companies": lib, "@/lib/company-matches": matchesLib,
    "@/lib/company-viewer": { getCompanyViewer: async () => viewer }, "@/lib/profile-skills": { readProfileSkills: async () => skills },
    "@/components/ui/error-state": { ErrorState: "ErrorState" },
    "@/lib/api/catalog": { getPublicCounts: async () => ({ types: { internship: items.length, research: 0 }, countries: {}, remote: 0 }) } };
  const list = await load("../src/app/(companies)/companies/page.tsx", { ...common, "@/components/companies/company-directory": directory });
  const profile = await load("../src/app/(companies)/companies/[slug]/page.tsx", { ...common,
    "next/navigation": { notFound() { throw new Error("NEXT_NOT_FOUND"); } }, "@/components/companies/company-header": header,
    "@/components/jobs/public-opportunity-card": { PublicOpportunityCard: "Card" }, "@/components/landing/reveal": { Reveal: "Reveal" },
    "@/components/workspace/recommended-jobs": { RecommendedJobs: "RecommendedJobs" }, "@/components/ui/empty-state": { EmptyState: "EmptyState" },
    "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/feature-flags": { opportunityCopilotEnabled: () => false },
    "@/app/(workspace)/jobs/assessment-action": { loadOpportunityAssessment: "loadAssessment", loadOpportunityCatalog: "loadCatalog" },
    "@/app/(workspace)/jobs/save-action": { saveOpportunity: "save" },
  });
  return {
    pages,
    list: async (query = {}) => render(list.default({ searchParams: Promise.resolve(query) })),
    profile: async (slug) => ({ tree: await render(profile.default({ params: Promise.resolve({ slug }) })), metadata: await profile.generateMetadata({ params: Promise.resolve({ slug }) }) }),
  };
}
const companiesPage = async (query = {}, { items = directoryItems(), fail = false } = {}) => (await companyPages(items, { fail })).list(query);
const companyPage = async (slug, items) => (await companyPages(items)).profile(slug);

test("/companies shows the real count, a GET form, country pills and the company grid", async () => {
  const tree = await companiesPage();
  assert.equal(text(nodes(tree).find((node) => node.type === "h1")), "Companies hiring now");
  assert.ok(nodes(tree).some((node) => node.type === "p" && text(node).startsWith("2 companies with open roles")));
  const form = nodes(tree).find((node) => node.type === "form");
  assert.equal(form.props.action, "/companies");
  assert.equal(form.props.method, undefined, "GET, works without JavaScript");
  assert.equal(form.props.id, "company-search-form");
  assert.ok(nodes(form).some((node) => node.type === "label" && node.props.htmlFor === "company-search" && text(node) === "Search companies"));
  assert.ok(!nodes(form).some((node) => node.type === "select"), "no country zone: Companies filters countries with pills");
  // "Sort by" sits outside the bar and joins its GET form through the form attribute.
  const sort = nodes(tree).find((node) => node.type === "select");
  assert.equal(sort.props.form, "company-search-form");
  assert.equal(sort.props.name, "sort");
  assert.deepEqual(nodes(sort).filter((node) => node.type === "option").map(text), ["Most open roles", "Name A–Z", "Posted most recently"]);
  assert.ok(nodes(form).some((node) => node.type === "button" && node.props.type === "submit"));
  const pills = nodes(tree).find((node) => node.type === "nav" && node.props["aria-label"] === "Countries");
  assert.deepEqual(nodes(pills).filter((node) => node.type === "Pill").map((node) => node.props.pill.label), ["All countries", "France", "United Kingdom"]);
  assert.equal(text(nodes(tree).find((node) => node.props["aria-live"] === "polite")), "2 companies");
  const grid = nodes(tree).find((node) => node.type === "Reveal");
  assert.equal(grid.props.className, "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4");
  assert.deepEqual(nodes(grid).filter((node) => node.type === "Link").map((node) => node.props.href), ["/companies/akur8", "/companies/sierra"]);
  assert.ok(!text(grid).includes("Best match") && !text(grid).includes("No match score"), "visitors see no match figures");
});

test("/companies keeps the country in the form, filters and clears", async () => {
  const tree = await companiesPage({ country: "GB", sort: "name" });
  const form = nodes(tree).find((node) => node.type === "form");
  assert.ok(nodes(form).some((node) => node.type === "input" && node.props.type === "hidden" && node.props.name === "country" && node.props.value === "GB"));
  assert.equal(text(nodes(tree).find((node) => node.props["aria-live"] === "polite")), "1 company");
  const empty = await companiesPage({ q: "nobody" });
  assert.ok(text(empty).includes("No companies match these filters"));
  assert.equal(nodes(empty).find((node) => node.type === "Link" && text(node) === "Clear filters").props.href, "/companies");
  const failed = await companiesPage({}, { fail: true });
  assert.ok(nodes(failed).some((node) => node.type === "ErrorState"));
});

test("/companies on mobile: full-width search bar, then sort, then sideways-scrolling pills", async () => {
  const tree = await companiesPage();
  const form = nodes(tree).find((node) => node.type === "form");
  const row = nodes(tree).find((node) => node.type === "div" && nodes(node).includes(form) && node.props.className?.includes("lg:flex-row"));
  assert.match(row.props.className, /flex-col/, "sort under the bar below 1024px, beside it from 1024px");
  assert.match(form.props.className, /lg:flex-1/, "only the bar grows");
  const pills = nodes(tree).find((node) => node.type === "nav" && node.props["aria-label"] === "Countries");
  for (const name of ["overflow-x-auto", "-mx-6", "px-6", "lg:flex-wrap", "lg:overflow-visible"]) assert.ok(pills.props.className.split(" ").includes(name), name);
  const sort = nodes(tree).find((node) => node.type === "select");
  assert.match(sort.props.className, /min-w-0 flex-1/);
  assert.match(sort.props.className, /sm:min-h-13\.5/, "the same height as the bar (54px)");
  assert.ok(nodes(row).filter((node) => node.type === "div" && nodes(node).includes(sort)).at(-1).props.className.includes("lg:w-72 lg:shrink-0"), "sort has a fixed width beside the bar");
  assert.ok(nodes(form).some((node) => node.type === "button" && node.props.className.includes("min-h-11")), "44px targets");
  const controls = await readFile(new URL("../src/components/explore/filter-controls.tsx", import.meta.url), "utf8");
  assert.match(controls, /min-h-11 shrink-0 items-center/, "pills are 44px tall and do not shrink");
});

test("a company card is one link to its page; for a student it adds the best match and only a not-eligible count", async () => {
  const { lib } = await companiesLib([]);
  const { card: { CompanyCard, companyInitials } } = await ui(lib);
  const [company] = lib.companiesFromOrganizations(organizationsOf([posting("Charles River Associates", { city: "Munich", posted_at: iso(0) }), posting("Charles River Associates", { city: "London", posted_at: iso(2) })]));
  const card = CompanyCard({ company });
  assert.equal(card.type, "Link");
  assert.equal(card.props.href, "/companies/charles-river-associates");
  assert.match(card.props.className, /LIFT/);
  assert.equal(nodes(card).filter((node) => node.type === "Link" || node.type === "a").length, 1, "no nested links");
  assert.equal(nodes(card).find((node) => node.type === "CompanyAvatar").props.initials, "CR");
  assert.equal(text(nodes(card).find((node) => node.type === "h3")), "Charles River Associates");
  assert.ok(text(card).includes("2open roles") && text(card).includes("Munich, London") && text(card).includes("Posted today"));
  assert.equal(companyInitials("Ştiinţă"), "Ş");
  const scored = CompanyCard({ company, match: { best: 81.6, roles: 1, notEligible: 0 } });
  assert.equal(scored.props.href, "/companies/charles-river-associates", "one address for everyone");
  assert.ok(text(scored).includes("Best match 82%"));
  assert.ok(text(scored).includes("1open role"), "open roles from the recommendations");
  assert.ok(!/eligible/.test(text(scored)), "no eligible count, and no not-eligible note when there are none");
  const mixed = CompanyCard({ company, match: { best: 40, roles: 3, notEligible: 2 } });
  assert.ok(text(mixed).includes("3open roles· 2 not eligible"));
  const unscored = CompanyCard({ company, match: null });
  assert.ok(text(unscored).includes("No match score yet") && text(unscored).includes("2open roles"));
});

const sierraItems = () => [posting("Sierra", { country: "GB", city: "London", company_domain: "sierra.ai", posted_at: iso(0) }), posting("SIERRA", { country: "GB", city: "London" }), posting("Akur8")];

test("an unknown company slug is notFound, for visitors and students", async () => {
  await assert.rejects(companyPage("nobody", sierraItems()), /NEXT_NOT_FOUND/);
  await assert.rejects((await companyPages(sierraItems(), { viewer: { api: fakeApi({}) } })).profile("nobody"), /NEXT_NOT_FOUND/);
});

test("the public company page shows the breadcrumb, card, figures, its roles without the company name, the match band and the note", async () => {
  const items = sierraItems();
  const { tree, metadata } = await companyPage("sierra", items);
  assert.equal(metadata.title, "Sierra | InternCalling");
  const crumbs = nodes(tree).find((node) => node.type === "nav" && node.props["aria-label"] === "Breadcrumb");
  assert.equal(nodes(crumbs).find((node) => node.type === "Link").props.href, "/companies");
  assert.equal(text(nodes(crumbs).find((node) => node.props["aria-current"] === "page")), "Sierra");
  assert.equal(text(nodes(tree).find((node) => node.type === "h1")), "Sierra");
  const site = nodes(tree).find((node) => node.type === "a");
  assert.equal(site.props.href, "https://sierra.ai");
  assert.equal(site.props.rel, "noopener noreferrer");
  assert.equal(site.props.target, "_blank");
  assert.match(text(site), /opens the company website/);
  assert.deepEqual(nodes(tree).filter((node) => node.type === "dt").map(text), ["Open roles", "Countries", "Latest posting"]);
  assert.deepEqual(nodes(tree).filter((node) => node.type === "dd").map(text), ["2", "1", "Today"]);
  assert.equal(text(nodes(tree).find((node) => node.props.id === "company-roles")), "Open roles at Sierra");
  const cards = nodes(tree).filter((node) => node.type === "Card");
  assert.deepEqual(cards.map((card) => card.props.opportunity.id), [items[0].id, items[1].id], "only this organization's postings");
  assert.ok(cards.every((card) => card.props.compact === true && card.props.showCompany === false));
  assert.equal(nodes(tree).find((node) => node.type === "Link" && text(node) === "Back to all companies").props.href, "/companies");
  assert.equal(text(nodes(tree).find((node) => node.props.id === "company-match")), "Do you fit Sierra's roles?");
  assert.ok(nodes(tree).some((node) => node.type === "Link" && node.props.href === "/jobs" && text(node) === "See your match score"));
  assert.ok(text(tree).includes("Applications take place on the official source website."));
  assert.ok(!/about sierra|description/i.test(text(tree)), "no invented company description");
  assert.ok(!nodes(tree).some((node) => node.type === "RecommendedJobs"), "visitors get the public list");
  assert.ok(!text(tree).includes("open in workspace"), "no workspace link: the page itself adapts");
});

test("the company page without a domain shows no website link", async () => {
  const { tree } = await companyPage("akur8", sierraItems());
  assert.ok(!nodes(tree).some((node) => node.type === "a"));
});

test("the company page on mobile: stacked card, wrapping figures, one-column roles, full-width Back, button under the text", async () => {
  const { tree } = await companyPage("sierra", sierraItems());
  const card = nodes(tree).find((node) => node.props["aria-labelledby"] === "company-name");
  for (const name of ["flex-col", "lg:flex-row", "lg:items-center"]) assert.ok(card.props.className.split(" ").includes(name), name);
  assert.match(nodes(card).find((node) => node.type === "dl").props.className, /flex-wrap/);
  assert.equal(nodes(tree).find((node) => node.type === "Reveal").props.className, "grid gap-4 sm:grid-cols-2 lg:grid-cols-3");
  const back = nodes(tree).find((node) => node.type === "Link" && text(node) === "Back to all companies");
  for (const name of ["w-full", "lg:w-auto", "min-h-11", "justify-center"]) assert.ok(back.props.className.split(" ").includes(name), name);
  const band = nodes(tree).find((node) => node.props["aria-labelledby"] === "company-match");
  for (const name of ["flex-col", "lg:flex-row"]) assert.ok(band.props.className.split(" ").includes(name), name);
});

async function card(opportunity, props = {}) {
  const { PublicOpportunityCard } = await load("../src/components/jobs/public-opportunity-card.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "./opportunity-card-content": { OpportunityCardContent: "Content", opportunityCardClasses: () => "" },
    "./company-avatar": { CompanyAvatar: "CompanyAvatar" }, "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "@/lib/opportunities": opportunities, "@/lib/company-logo": companyLogo, "@/lib/company-slug": slugs, "@/lib/organization-logo": organizationLogo,
  });
  return nodes(PublicOpportunityCard({ opportunity, compact: true, ...props }));
}

test("compact cards link the company name to its page above the card's cover link", async () => {
  const tree = await card(posting("Société Générale"));
  const company = tree.find((node) => node.type === "Link" && node.props.href === "/companies/societe-generale");
  assert.equal(text(company), "Société Générale");
  assert.match(company.props.className, /relative z-10/);
  const none = await card(posting(null));
  assert.ok(!none.some((node) => node.type === "Link" && String(node.props.href).startsWith("/companies/")));
  const own = await card(posting("Sierra"), { showCompany: false });
  assert.ok(!own.some((node) => node.type === "CompanyAvatar"), "no logo on the company's own page");
  assert.ok(!text({ props: { children: own } }).includes("Sierra"), "no repeated company name");
  assert.ok(own.some((node) => node.type === "Badge"), "the type stays");
});

test("the landing band links only companies that have a page, and its hidden copy stays out of the tab order", async () => {
  const { uniqueCompanies } = await load("../src/lib/landing-companies.ts", { "./company-logo": companyLogo, "./organization-logo": organizationLogo, "./company-slug": slugs });
  const band = uniqueCompanies([posting("Sierra"), posting("Akur8")], undefined, new Set(["sierra"]));
  assert.deepEqual(band.map(({ name, href }) => [name, href]), [["Sierra", "/companies/sierra"], ["Akur8", null]]);
  const react = { useState: (value) => [value, () => {}], useSyncExternalStore: () => false };
  const { CompanyMarquee } = await load("../src/components/landing/company-marquee.tsx", {
    react, "react/jsx-runtime": runtime, "next/link": link, "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "./use-reduced-motion": { usePrefersReducedMotion: () => false },
  });
  const tree = nodes(expand(CompanyMarquee({ companies: band })));
  const links = tree.filter((node) => node.type === "Link");
  assert.deepEqual(links.map((node) => [node.props.href, node.props.tabIndex]), [["/companies/sierra", undefined], ["/companies/sierra", -1]]);
  assert.ok(tree.some((node) => /group-focus-within:\[animation-play-state:paused\]/.test(node.props.className ?? "")), "focus pauses the band");
  const landing = await readFile(new URL("../src/app/(public)/page.tsx", import.meta.url), "utf8");
  assert.match(landing, /getCompanyDirectory\(\)\.catch\(\(\) => null\)/);
});

test("the public menu lists Companies between Explore and Sign in and marks the current page", async () => {
  let pathname = "/companies";
  const { PublicNav } = await load("../src/components/navigation/public-nav.tsx", { "react/jsx-runtime": runtime, "next/link": link, "next/navigation": { usePathname: () => pathname }, "./account-avatar": { ProfileAvatarLink: "ProfileAvatarLink" } });
  const links = () => nodes(PublicNav({})).filter((node) => node.type === "Link");
  assert.deepEqual(links().map(text), ["Home", "Explore", "Companies", "Sign in", "Open workspace"]);
  assert.equal(links().find((node) => text(node) === "Companies").props["aria-current"], "page");
  assert.equal(links().find((node) => text(node) === "Explore").props["aria-current"], undefined);
  pathname = "/companies/sierra";
  assert.equal(links().find((node) => text(node) === "Companies").props["aria-current"], "true");
  pathname = "/explore";
  assert.equal(links().find((node) => text(node) === "Explore").props["aria-current"], "page");
  assert.equal(links().find((node) => text(node) === "Companies").props["aria-current"], undefined);
  assert.equal(links().find((node) => text(node) === "Companies").props.className.includes("min-h-11"), true);
  const layout = await readFile(new URL("../src/app/(public)/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /<PublicNav account=\{account\} \/>/);
});

test("the companies layout picks the AppShell for a completed account and the public frame for everyone else", async () => {
  let viewer = null;
  const { default: CompaniesLayout } = await load("../src/app/(companies)/layout.tsx", {
    "react/jsx-runtime": runtime, "@/lib/company-viewer": { getCompanyViewer: async () => viewer },
    "../(public)/layout": { default: "PublicLayout", __esModule: true }, "../(workspace)/layout": { default: "WorkspaceLayout", __esModule: true },
  });
  assert.equal((await CompaniesLayout({ children: "page" })).type, "PublicLayout");
  viewer = { api: {} };
  const shell = await CompaniesLayout({ children: "page" });
  assert.equal(shell.type, "WorkspaceLayout", "the same AppShell, sidebar and drawer as the rest of the workspace");
  assert.equal(shell.props.children, "page");
  const routes = await readFile(new URL("../src/app/(companies)/layout.tsx", import.meta.url), "utf8");
  assert.match(routes, /import PublicLayout from "\.\.\/\(public\)\/layout"/, "reuses the public frame, no copy");
  assert.match(routes, /import WorkspaceLayout from "\.\.\/\(workspace\)\/layout"/, "reuses the workspace frame, no copy");
});

test("only a signed-in student with a completed profile is a company viewer; others see the public page", async () => {
  const onboarding = await load("../src/lib/onboarding.ts");
  const complete = { degree_level: "master", university: "TU Munich", field_of_study: "Informatics", graduation_year: 2027 };
  let state;
  const { getCompanyViewer } = await load("../src/lib/company-viewer.ts", {
    "server-only": {}, react: { cache: (fn) => fn }, "@/lib/auth/account": { getAccountState: async () => { if (state instanceof Error) throw state; return state; } }, "@/lib/onboarding": onboarding,
    "@/lib/account-name": await load("../src/lib/account-name.ts"),
  });
  state = { kind: "ready", api: "api", profile: complete };
  assert.equal((await getCompanyViewer()).api, "api");
  for (const other of [{ kind: "guest" }, { kind: "not-configured" }, { kind: "unavailable" }, { kind: "profile-error", message: "x" },
    { kind: "ready", api: "api", profile: { ...complete, university: null } }, new Error("down")]) {
    state = other;
    assert.equal(await getCompanyViewer(), null, JSON.stringify(other.kind ?? "error"));
  }
});

async function sidebarModule() {
  return load("../src/components/navigation/sidebar.tsx", { "react/jsx-runtime": runtime, "next/link": link, "next/image": { default: "Image", __esModule: true }, "@/components/brand/brand-logo": { BrandLogo: "BrandLogo" }, "@/components/ui/icon": { Icon: "Icon" } });
}

test("the workspace sidebar and mobile drawer link to /companies with an icon and a rail tooltip", async () => {
  const { default: WorkspaceLayout } = await load("../src/app/(workspace)/layout.tsx", {
    "react/jsx-runtime": runtime, "next/navigation": { redirect() { throw new Error("redirected"); } },
    "@/lib/auth/account": { getAccountState: async () => ({ kind: "ready", config: {}, user: { id: "u", email: "a@example.invalid", emailAddress: "a@example.invalid", reviewer: false } }) },
    "@/components/layout/app-shell": { AppShell: "AppShell" }, "@/components/auth/auth-boundary": { AuthBoundary: "AuthBoundary" },
    "@/components/auth/account-problem": { AccountProblem: "AccountProblem" }, "@/components/auth/sign-out-button": { SignOutButton: "SignOutButton" },
    "@/components/navigation/sidebar": { railItem: "", railLabel: "" }, "@/components/navigation/account-avatar": { AccountAvatar: "AccountAvatar" },
    "@/lib/account-name": await load("../src/lib/account-name.ts"),
  });
  const shell = nodes(await WorkspaceLayout({ children: "page" })).find((node) => node.type === "AppShell");
  assert.deepEqual(shell.props.navigation.find((entry) => entry.label === "Companies"), { href: "/companies", label: "Companies", icon: "building" });
  assert.ok(!shell.props.navigation.some((entry) => entry.href.startsWith("/jobs/")), "nothing lives under /jobs any more");
  const icons = await readFile(new URL("../src/components/ui/icon.tsx", import.meta.url), "utf8");
  assert.match(icons, /\n  building: "/);
  const appShell = await readFile(new URL("../src/components/layout/app-shell.tsx", import.meta.url), "utf8");
  assert.equal(appShell.match(/<Sidebar items=\{navigation\}/g).length, 2, "the rail and the mobile drawer share the list");
  const sidebar = await readFile(new URL("../src/components/navigation/sidebar.tsx", import.meta.url), "utf8");
  assert.match(sidebar, /<span className=\{railLabel\}>\{item\.label\}<\/span>/, "every item gets the rail tooltip");
});

test("Companies is active only on /companies*, Jobs only on /jobs*, in the rail and the drawer", async () => {
  const { Sidebar } = await sidebarModule();
  const items = [{ href: "/jobs", label: "Jobs", icon: "jobs" }, { href: "/early-careers", label: "Early careers", icon: "award" }, { href: "/companies", label: "Companies", icon: "building" }];
  const current = (path, drawer) => nodes(Sidebar({ items, activePath: path, ...(drawer ? { onNavigate() {} } : { onToggleCollapsed() {}, collapsed: false }) }))
    .filter((node) => node.type === "Link" && node.props["aria-current"] === "page").map((node) => node.props.href);
  for (const drawer of [false, true]) {
    assert.deepEqual(current("/companies", drawer), ["/companies"]);
    assert.deepEqual(current("/companies/sierra", drawer), ["/companies"]);
    assert.deepEqual(current("/jobs", drawer), ["/jobs"]);
    assert.deepEqual(current("/jobs/anything", drawer), ["/jobs"]);
  }
});

test("there is one /companies address: the /jobs/companies routes and the workspace link are gone", async () => {
  const { access } = await import("node:fs/promises");
  for (const gone of ["../src/app/(workspace)/jobs/companies/page.tsx", "../src/app/(workspace)/jobs/companies/[slug]/page.tsx", "../src/app/(public)/companies/page.tsx", "../src/app/(public)/companies/[slug]/page.tsx"]) {
    await assert.rejects(access(new URL(gone, import.meta.url)), undefined, gone);
  }
  for (const file of ["../src/components/companies/company-header.tsx", "../src/components/companies/company-directory.tsx", "../src/app/(companies)/companies/page.tsx", "../src/app/(companies)/companies/[slug]/page.tsx", "../src/lib/company-slug.ts"]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /open in workspace|jobs\/companies|companyScope|CompanyScope/, file);
  }
});

test("best match, open roles and not-eligible roles are computed per company from one paged read, never one request per company", async () => {
  const internships = [recommendation("Sierra", 72), recommendation(" sierra ", 88, "review"), recommendation("Sierra", 40, "not_eligible"),
    recommendation("Akur8", 0, "possibly_eligible"), ...Array.from({ length: 230 }, (_, index) => recommendation(`Co ${index % 40}`, 10, "unknown"))];
  const api = fakeApi({ internship: internships, research: [recommendation("Sierra", 95, "eligible", "research")] });
  const { items, truncated } = await matchesLib.readRecommendations(api, ["internship", "research", "internship"]);
  assert.equal(items.length, internships.length + 1);
  assert.equal(truncated, false);
  assert.equal(api.calls.length, 4, "internship pages 1-3 and research page 1");
  assert.ok(api.calls.every((path) => /page_size=100/.test(path) && /is_active=true/.test(path)));
  const matches = matchesLib.companyMatches(items);
  assert.deepEqual(matches.get("sierra"), { best: 95, roles: 4, notEligible: 1 }, "every status counts as a role; only not_eligible is noted");
  assert.deepEqual(matches.get("akur8"), { best: 0, roles: 1, notEligible: 0 }, "a zero score is a score");
  assert.equal(matchesLib.MAX_RECOMMENDATION_PAGES, 10);
  const big = fakeApi({ internship: Array.from({ length: 2500 }, () => recommendation("Big", 5)), research: [recommendation("Lab", 50, "eligible", "research")] });
  const capped = await matchesLib.readRecommendations(big, ["internship", "research"]);
  assert.equal(big.calls.length, 10, "the shared page budget");
  assert.equal(capped.truncated, true);
  assert.equal(matchesLib.hasMatchProfile([]), false);
  assert.equal(matchesLib.hasMatchProfile(null), false);
  assert.equal(matchesLib.hasMatchProfile([{ id: "s", name: "Python" }]), true);
  const source = await readFile(new URL("../src/lib/company-matches.ts", import.meta.url), "utf8");
  assert.match(source, /^import "server-only";/);
  assert.match(source, /TODO\(api\): replace the directory's paged read with a per-company best-match summary/, "only the directory still waits for the API");
  assert.doesNotMatch(source, /companyRecommendations|search"/, "no name search and no exact filtering on the client");
});

test("one company's recommendations ask for its organization; best score and order come from them", async () => {
  const api = fakeApi({ internship: [recommendation("Sierra", 40), recommendation("Sierra AI", 99), recommendation(" SIERRA ", 70)], research: [recommendation("Sierra", 55, "eligible", "research")] });
  const { items } = await matchesLib.readRecommendations(api, ["internship"], "Sierra");
  assert.deepEqual(api.calls.map((path) => new URL(path, "http://api.invalid").searchParams.get("organization")), ["Sierra"], "one request, the employer's exact name");
  assert.deepEqual(items.map((item) => item.opportunity.organization), ["Sierra", " SIERRA "], "the API leaves other employers out");
  assert.equal(matchesLib.bestScore(items), 70);
  assert.equal(matchesLib.bestScore([]), null);
  assert.equal(matchesLib.bestScore([{ ...recommendation("X", 0), match: { score: Number.NaN } }]), null, "no score, no best match");
  const merged = matchesLib.byBestMatch([recommendation("Sierra", 40), recommendation("Sierra", 55, "eligible", "research"), recommendation("Sierra", 70)]);
  assert.deepEqual(merged.map((item) => item.match.score), [70, 55, 40], "several types merge best first");
});

test("signed in, /companies sorts by best match and shows best match, open roles and not-eligible counts from the recommendations", async () => {
  const api = fakeApi({ internship: [recommendation("Sierra", 64), recommendation("Sierra", 30, "not_eligible"), recommendation("Akur8", 91, "possibly_eligible")] });
  const pages = await companyPages(directoryItems(), { viewer: { api } });
  skills = [{ id: "s", name: "Python" }];
  const tree = await pages.list();
  const form = nodes(tree).find((node) => node.type === "form");
  assert.equal(form.props.action, "/companies");
  assert.equal(nodes(tree).find((node) => node.type === "select").props.defaultValue, "match");
  const cards = nodes(nodes(tree).find((node) => node.type === "Reveal")).filter((node) => node.type === "Link");
  assert.deepEqual(cards.map((node) => node.props.href), ["/companies/akur8", "/companies/sierra"], "best match first");
  assert.ok(text(cards[0]).includes("Best match 91%") && text(cards[0]).includes("1open role") && !text(cards[0]).includes("not eligible"));
  assert.ok(text(cards[1]).includes("Best match 64%") && text(cards[1]).includes("2open roles· 1 not eligible"));
  assert.ok(!/you're eligible/.test(text(tree)));
  assert.equal(api.calls.filter((path) => path.includes("/recommended")).length, 1, "one read for every company");
  assert.ok(nodes(tree).find((node) => node.type === "nav" && node.props["aria-label"] === "Countries").props.className.includes("-mx-5"), "pills bleed into the AppShell gutter");
  skills = [];
  const noCv = await pages.list({ sort: "name" });
  const plain = nodes(nodes(noCv).find((node) => node.type === "Reveal")).filter((node) => node.type === "Link");
  assert.ok(plain.every((node) => text(node).includes("No match score yet")), "no CV, no scores");
  assert.ok(text(plain[1]).includes("2open roles· 1 not eligible"), "the role figures stay");
  assert.ok(text(noCv).includes("to see a match score for every company"));
  skills = [{ id: "s", name: "Python" }];
  const down = await (await companyPages(directoryItems(), { viewer: { api: fakeApi({}, { fail: true }) } })).list();
  assert.ok(text(down).includes("could not be loaded right now"));
  assert.ok(text(nodes(down).find((node) => node.type === "Reveal")).includes("2open roles"), "still listed with catalog figures");
});

test("signed in, the company page shows Your best match, figures from the recommendations and the roles in the Jobs list and panel", async () => {
  const api = fakeApi({ internship: [recommendation("Sierra", 64, "eligible", "internship", { country: "GB", posted_at: iso(1) }), recommendation("SIERRA", 83, "review", "internship", { country: "FR", posted_at: iso(3) }), recommendation("Sierra Labs", 99)] });
  const pages = await companyPages(sierraItems(), { viewer: { api } });
  const { tree, metadata } = await pages.profile("sierra");
  assert.equal(metadata.title, "Sierra | InternCalling");
  const crumbs = nodes(tree).find((node) => node.type === "nav" && node.props["aria-label"] === "Breadcrumb");
  assert.equal(nodes(crumbs).find((node) => node.type === "Link").props.href, "/companies");
  assert.deepEqual(nodes(tree).filter((node) => node.type === "dt").map(text), ["Open roles", "Countries", "Latest posting", "Your best match"]);
  assert.deepEqual(nodes(tree).filter((node) => node.type === "dd").map(text), ["2", "2", "Yesterday", "83%"], "no eligible count; figures from the recommendations");
  const recommendedCalls = api.calls.filter((path) => path.includes("/recommended"));
  assert.equal(recommendedCalls.length, 1, "one request: the company posts one type");
  const params = new URL(recommendedCalls[0], "http://api.invalid").searchParams;
  assert.deepEqual([params.get("organization"), params.get("opportunity_type"), params.get("search")], ["Sierra", "internship", null], "organization=<name>, not a name search");
  const jobs = nodes(tree).find((node) => node.type === "RecommendedJobs");
  assert.deepEqual(jobs.props.items.map((item) => [item.opportunity.organization, item.match.score]), [["SIERRA", 83], ["Sierra", 64]], "the API's exact organization match, best first");
  assert.deepEqual([jobs.props.loadAssessment, jobs.props.loadCatalog, jobs.props.saveAction], ["loadAssessment", "loadCatalog", "save"], "the same panel, Save and assessment as Jobs");
  assert.equal(text(nodes(jobs.props.children).find((node) => node.type === "h2")), "Open roles at Sierra");
  const back = nodes(jobs.props.children).find((node) => node.type === "Link");
  assert.equal(back.props.href, "/companies");
  for (const name of ["w-full", "lg:w-auto", "min-h-11"]) assert.ok(back.props.className.split(" ").includes(name), name);
  assert.ok(!nodes(tree).some((node) => node.type === "Card"), "students get the Jobs list, not the public tiles");
  skills = [];
  assert.equal(text(nodes((await pages.profile("sierra")).tree).filter((node) => node.type === "dd").at(-1)), "No score yet");
  skills = [{ id: "s", name: "Python" }];
  const failing = await companyPages(sierraItems(), { viewer: { api: fakeApi({}, { fail: true }) } });
  assert.ok(nodes((await failing.profile("sierra")).tree).some((node) => node.type === "ErrorState"));
});

test("every company link goes to /companies/<slug>, in the workspace and on public pages", async () => {
  assert.equal(slugs.companyHref("Société Générale"), "/companies/societe-generale");
  assert.equal(slugs.companyHref.length, 1, "no scope argument");
  assert.ok((await card(posting("Sierra"))).some((node) => node.type === "Link" && node.props.href === "/companies/sierra"));
  const recommended = await readFile(new URL("../src/components/workspace/recommended-jobs.tsx", import.meta.url), "utf8");
  assert.match(recommended, /companyHref: companyHref\(job\.organization\)/, "Jobs cards");
  const detail = await readFile(new URL("../src/components/jobs/opportunity-detail-view.tsx", import.meta.url), "utf8");
  assert.match(detail, /companyHref\(company\)/, "the detail view and Jobs panel");
});
