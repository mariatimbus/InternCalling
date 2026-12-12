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

const opportunities = await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) });
const job = (extra = {}) => ({ id: "job-1", title: "Role", organization: "Company", location: "Berlin", opportunity_type: "internship", posted_at: null, deadline: null, source: "x", skills: [], ...extra });

test("one shared label for a missing deadline", () => {
  assert.equal(opportunities.NO_DEADLINE_LABEL, "No deadline stated");
});

async function publicCard(opportunity, compact = false) {
  const { PublicOpportunityCard } = await load("../src/components/jobs/public-opportunity-card.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link", __esModule: true },
    "./opportunity-card-content": { OpportunityCardContent: "Content", opportunityCardClasses: () => "card" },
    "./company-avatar": { CompanyAvatar: "CompanyAvatar" }, "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "@/lib/opportunities": opportunities, "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null },
  });
  return PublicOpportunityCard({ opportunity, compact });
}
const deadlineTerm = (tree) => nodes(tree).find((node) => node.type === "div" && nodes(node).some((child) => child.type === "dt" && child.props.children === "Deadline"));

test("/explore cards show the deadline as before, or No deadline stated in muted text", async () => {
  const dated = deadlineTerm(await publicCard(job({ deadline: "2027-01-31T00:00:00Z" })));
  const date = nodes(dated).find((node) => node.type === "dd");
  assert.deepEqual(date.props, { className: "font-medium text-foreground", children: "31/01/2027" }, "unchanged when the deadline exists");

  const card = await publicCard(job());
  const missing = nodes(deadlineTerm(card)).find((node) => node.type === "dd");
  assert.deepEqual(missing.props, { className: "text-muted", children: "No deadline stated" }, "the row is no longer hidden");
  assert.ok(nodes(card).some((node) => node.type === "dl"), "the facts list is shown even without a degree level");
});

test("the landing tile reads the same shared label", async () => {
  const tile = await publicCard(job(), true);
  const label = nodes(tile).findLast((node) => node.type === "span" && text(node) === "No deadline stated");
  assert.equal(label.props.className, "text-muted");
  assert.match(text(await publicCard(job({ deadline: "2027-01-31T00:00:00Z" }), true)), /Deadline 31\/01\/2027/);
});

test("Jobs card metadata mutes a stated absence and keeps other values in the foreground", async () => {
  const { JobCard } = await load("../src/components/jobs/job-card.tsx", {
    "react/jsx-runtime": runtime, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "./opportunity-card-content": { OpportunityCardContent: "Content", opportunityCardClasses: () => "card" },
  });
  const card = JobCard({ job: { id: "job-1", title: "Role", company: "Company" }, density: "compact", onSelect() {},
    metadata: [{ label: "Deadline", value: "No deadline stated", muted: true }, { label: "Study year", value: "2, 3" }] });
  const values = nodes(card).filter((node) => node.type === "dd").map((node) => [node.props.children, node.props.className]);
  assert.deepEqual(values, [["No deadline stated", "text-muted"], ["2, 3", "text-foreground"]]);
  const dated = JobCard({ job: { id: "job-1", title: "Role", company: "Company" }, density: "compact", onSelect() {}, metadata: [{ label: "Deadline", value: "31/01/2027" }] });
  assert.deepEqual(nodes(dated).find((node) => node.type === "dd").props, { className: "text-foreground", children: "31/01/2027" }, "unchanged when the deadline exists");
});

test("the detail brief footer states a missing deadline instead of staying empty", async () => {
  const { DetailPanel } = await load("../src/components/jobs/detail-panel.tsx", {
    "react/jsx-runtime": runtime, "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/opportunities": opportunities,
    "./match-score": { MatchScore: "MatchScore" }, "./company-mark": { CompanyMark: "CompanyMark" }, "./eligibility-badge": { EligibilityBadge: "EligibilityBadge" },
  });
  const brief = (deadlineLabel) => {
    const tree = nodes(DetailPanel({ job: { title: "Role", company: "Company", initials: "CO", location: "Berlin", skills: [], responsibilities: [], requirements: [], description: "", deadlineLabel } }));
    return tree.filter((node) => node.type === "p").at(-1);
  };
  assert.equal(brief("Applications close on 31 January 2027").props.children, "Applications close on 31 January 2027");
  assert.equal(brief("").props.children, "No deadline stated");
  assert.match(brief("").props.className, /text-muted/);
});
