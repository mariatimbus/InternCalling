import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const employers = JSON.parse(await readFile(new URL("../../api/src/opportunity_api/ingestion/sources/employers.json", import.meta.url), "utf8"));

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, resolveJsonModule: true, esModuleInterop: true },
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
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" || typeof child === "number" ? String(child) : child && typeof child === "object" ? text(child) : "").join("");

const job = (index, extra = {}) => ({ id: "job-" + index, title: "Role " + index, organization: "Company " + index, location: "Berlin", opportunity_type: "internship", posted_at: null, deadline: null, source: "x", skills: [], ...extra });
const page = { total: 255, page: 1, page_size: 30, items: Array.from({ length: 30 }, (_, index) => job(index + 1)) };

async function landing(result) {
  const calls = [];
  const { default: Home } = await load("../src/app/(public)/page.tsx", {
    "react/jsx-runtime": runtime, "@/lib/account-deletion": { ACCOUNT_DELETED_NOTICE: "Your account was deleted." },
    "@/components/jobs/public-opportunity-card": { PublicOpportunityCard: "Card" },
    "@/components/ui/empty-state": { EmptyState: "Empty" }, "@/components/ui/error-state": { ErrorState: "Error" },
    "@/components/landing/landing-hero": { LandingHero: "LandingHero" },
    "@/components/landing/company-marquee": { CompanyMarquee: "CompanyMarquee" },
    "@/components/landing/matching-section": { MatchingSection: "MatchingSection" },
    "@/components/landing/how-it-works": { HowItWorks: "HowItWorks" },
    "@/components/landing/view-all-link": { ViewAllLink: "ViewAllLink" },
    "@/components/landing/reveal": { Reveal: "Reveal" },
    "@/lib/landing-companies": { uniqueCompanies: () => [] },
    "@/lib/company-viewer": { getPublicViewer: async () => globalThis.__viewer ?? null }, "@/lib/companies": { getCompanyDirectory: async () => ({ companies: [] }) },
    "@/lib/api/catalog": {
      getPublicCatalog: async (options) => { calls.push(options); if (result instanceof Error) throw result; return result; },
      getPublicCounts: async () => null,
    },
  });
  return { tree: nodes(await Home()), calls };
}

test("the grid shows the six newest postings from the hero's 30-item page without another request", async () => {
  const { tree, calls } = await landing(page);
  assert.deepEqual(calls, [{ pageSize: 30 }], "one catalog read for the whole page");
  const cards = tree.filter((node) => node.type === "Card");
  assert.deepEqual(cards.map((node) => node.props.opportunity.id), page.items.slice(0, 6).map(({ id }) => id));
  assert.ok(cards.every((node) => node.props.compact === true), "landing cards use the compact variant");
  const grid = tree.find((node) => node.type === "Reveal");
  assert.ok(nodes(grid).filter((child) => child.type === "Card").length === 6, "the cards are the reveal group's direct children");
  assert.equal(grid.props.as, undefined, "a div grid");
  assert.match(grid.props.className, /sm:grid-cols-2/);
  assert.match(grid.props.className, /lg:grid-cols-3/);
  assert.equal(tree.find((node) => node.type === "LandingHero").props.openTotal, 255);
  assert.ok(!tree.some((node) => node.type === "Error" || node.type === "Empty"));
  assert.match(text({ props: { children: tree } }), /Applications take place on the official source website/, "the closing note stays");
});

test("the grid keeps its error and empty states", async () => {
  const failed = await landing(new Error("down"));
  assert.ok(failed.tree.some((node) => node.type === "Error"));
  assert.ok(!failed.tree.some((node) => node.type === "Card" || node.type === "ViewAllLink"));
  const empty = await landing({ ...page, total: 0, items: [] });
  assert.ok(empty.tree.some((node) => node.type === "Empty"));
  assert.equal(empty.tree.find((node) => node.type === "ViewAllLink").props.total, 0);
});

test("View all shows the real total next to the heading and links to /explore", async () => {
  const { tree } = await landing(page);
  const header = tree.find((node) => node.type === "div" && nodes(node).some((child) => child.props?.id === "opportunities-heading"));
  assert.equal(nodes(header).find((node) => node.type === "ViewAllLink").props.total, 255);

  const { ViewAllLink } = await load("../src/components/landing/view-all-link.tsx", { "react/jsx-runtime": runtime, "next/link": { default: "Link", __esModule: true }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" } });
  const link = ViewAllLink({ total: 255 });
  assert.equal(link.type, "Link");
  assert.equal(link.props.href, "/explore");
  assert.equal(text(link).replace(/\s+/g, " ").trim(), "View all 255 opportunities", "accessible name reads naturally");
  assert.match(link.props.className, /rounded-full border border-border/);
  assert.match(link.props.className, /hover:bg-primary hover:text-on-primary/);
  const [count, arrow] = nodes(link).filter((node) => node.type === "span");
  assert.equal(text(count), "255");
  assert.match(count.props.className, /bg-primary\/10 .*text-accent/);
  assert.equal(arrow.props["aria-hidden"], "true");
  assert.match(arrow.props.className, /rounded-full bg-primary text-on-primary/);
  assert.match(arrow.props.className, /motion-safe:group-hover:translate-x-\[3px\]/, "the arrow slides only when motion is allowed");
  assert.ok(!/(?<!motion-safe:)transition/.test(link.props.className + count.props.className + arrow.props.className), "every transition is motion-safe");
});

const cardModule = async () => load("../src/components/jobs/public-opportunity-card.tsx", {
  "react/jsx-runtime": runtime, "next/link": { default: "Link", __esModule: true },
  "./opportunity-card-content": { OpportunityCardContent: "Content", opportunityCardClasses: () => "default-card" },
  "./company-avatar": { CompanyAvatar: "CompanyAvatar" }, "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
  "@/lib/opportunities": await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) }),
  "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null },
});
const hoverClasses = ["hover:border-primary", "motion-safe:transition-[translate,border-color]", "motion-safe:duration-200", "motion-safe:hover:-translate-y-1"];

async function card(opportunity, now = Date.parse("2026-12-11T00:00:00Z")) {
  const realNow = Date.now;
  Date.now = () => now;
  try {
    const { PublicOpportunityCard } = await cardModule();
    return { compact: PublicOpportunityCard({ opportunity, compact: true }), regular: PublicOpportunityCard({ opportunity }) };
  } finally { Date.now = realNow; }
}

test("compact cards show company, posted label, type, title link, location and deadline", async () => {
  const { compact } = await card(job(1, { posted_at: "2026-12-06T00:00:00Z", deadline: "2027-01-31T00:00:00Z", organization: "Sierra", company_domain: "sierra.ai" }));
  const tree = nodes(compact);
  assert.equal(compact.type, "article");
  assert.equal(tree.find((node) => node.type === "CompanyAvatar").props.logoUrl, "/company-logos/sierra.ai.png");
  assert.equal(tree.find((node) => node.type === "CompanyAvatar").props.initials, "SI");
  const all = text(compact);
  assert.match(all, /Sierra/);
  assert.match(all, /Posted 5 days ago/);
  assert.equal(text(tree.find((node) => node.type === "Badge")), "Internship");
  const title = tree.find((node) => node.type === "h3");
  const link = nodes(title).find((node) => node.type === "Link");
  assert.equal(link.props.href, "/explore/job-1");
  assert.match(link.props.className, /after:absolute after:inset-0/, "the title link covers the whole card");
  assert.match(all, /Berlin/);
  assert.match(all, /Deadline 31\/01\/2027/);
  assert.ok(!/View details/.test(all), "no large View details button");
  assert.match(compact.props.className, /hover:border-primary/);
  const { liftOnHover } = await cardModule();
  assert.deepEqual(liftOnHover.split(" "), hoverClasses, "lifts 4px and takes the primary border, only animating when motion is allowed");
  assert.ok(compact.props.className.endsWith(liftOnHover), "the tile uses the shared hover classes");
  assert.ok(!/(?<!motion-safe:)(?<!motion-safe:hover:)(transition|translate)/.test(compact.props.className.replace(liftOnHover, "")), "no other motion");
  assert.ok(!/shadow/.test(compact.props.className), "flat surface");
});

test("compact cards say No deadline stated in muted text when the deadline is missing", async () => {
  const { compact } = await card(job(2));
  const missing = nodes(compact).findLast((node) => node.type === "span" && text(node) === "No deadline stated");
  assert.ok(missing, "the empty deadline is stated honestly");
  assert.match(missing.props.className, /text-muted/);
  assert.ok(!nodes(compact).some((node) => node.type === "Link" && /^\/opportunities\//.test(node.props.href)));
});

test("the regular card used by /explore is unchanged", async () => {
  const { regular } = await card(job(3, { deadline: "2027-01-31T00:00:00Z" }));
  assert.equal(regular.props.className, "default-card");
  const links = nodes(regular).filter((node) => node.type === "Link");
  assert.ok(links.some((node) => text(node).startsWith("View details")));
  assert.ok(links.every((node) => node.props.href === "/opportunities/job-3"));
  assert.match(text(regular), /31\/01\/2027/);
});

test("How InternCalling works lists the three numbered steps from the mockup", async () => {
  const cards = await cardModule();
  const { HowItWorks, HOW_IT_WORKS_STEPS } = await load("../src/components/landing/how-it-works.tsx", { "react/jsx-runtime": runtime, "@/components/jobs/public-opportunity-card": cards, "./reveal": { Reveal: "Reveal" } });
  const section = HowItWorks();
  const tree = nodes(section);
  assert.equal(section.props["aria-labelledby"], "how-heading");
  assert.equal(section.props.id, "how-it-works");
  assert.match(section.props.className, /bg-nav-track/);
  assert.equal(text(tree.find((node) => node.type === "h2")), "How InternCalling works");
  const list = tree.filter((node) => node.type === "Reveal");
  assert.equal(list.length, 1);
  assert.equal(list[0].props.as, "ol", "an ordered list carries the numbering, revealed step by step");
  assert.match(list[0].props.className, /mt-8 grid gap-5 md:grid-cols-3/);
  const steps = tree.filter((node) => node.type === "li");
  assert.deepEqual(steps.map((step) => text(nodes(step).find((node) => node.type === "h3"))), ["Upload your CV", "See where you fit", "Apply and track"]);
  assert.deepEqual(steps.map((step) => text(nodes(step).find((node) => node.props?.["aria-hidden"] === "true"))), ["1", "2", "3"]);
  assert.deepEqual(steps.map((step) => text(nodes(step).find((node) => node.type === "p"))), HOW_IT_WORKS_STEPS.map(({ text }) => text));
  assert.ok(steps.every((step) => /rounded-card border border-line bg-card/.test(step.props.className)));
  for (const step of steps) {
    const classes = step.props.className.split(" ");
    assert.ok(hoverClasses.every((name) => classes.includes(name)), "same hover lift as the opportunity tiles");
    assert.ok(step.props.className.endsWith(cards.liftOnHover), "reuses the shared classes");
    assert.ok(!/shadow|cursor-pointer|focus/.test(step.props.className), "flat and not interactive");
    assert.equal(step.props.tabIndex, undefined, "not focusable");
    assert.ok(!nodes(step).some((node) => node.type === "Link" || node.type === "a" || node.type === "button"), "no link or button inside");
  }
});
