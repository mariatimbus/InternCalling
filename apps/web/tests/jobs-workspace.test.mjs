import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
    assert.ok(name in dependencies, "Unexpected dependency " + name);
    return dependencies[name];
  }, exports);
  return exports;
}

const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx };
const nodes = (tree) => tree?.props ? [tree, ...[tree.props.children].flat(Infinity).flatMap(nodes)] : [];
/** Renders local function components (the shared SearchBar) so their host elements are in the tree. */
const expand = (tree) => Array.isArray(tree) ? tree.map(expand) : !tree || typeof tree !== "object" ? tree
  : typeof tree.type === "function" ? expand(tree.type(tree.props)) : { ...tree, props: { ...tree.props, children: expand(tree.props.children) } };
const jobs = "../src/app/(workspace)/jobs/";
const id = "00000000-0000-4000-8000-000000000001";
const opportunity = { id, title: "Engineering intern", opportunity_type: "internship", url: "https://example.invalid/role" };
const row = (status, entry = opportunity) => ({
  id: "tracker-" + entry.id, opportunity_id: entry.id, status,
  opportunity: { id: entry.id, title: entry.title, opportunity_type: entry.opportunity_type, organization: null, deadline: null },
  applied_at: status === "saved" ? null : "2026-11-01T00:00:00Z", notes: "Keep this history",
});
const { ApiError } = await load("../src/lib/api/client.ts");
const jobsUrl = await load("../src/lib/jobs-url.ts");
const detailUi = await load("../src/components/jobs/opportunity-details.tsx", {
  "react/jsx-runtime": runtime, "@/components/ui/badge": { Badge: "Badge" },
});
const assessmentApi = await load("../src/lib/api/opportunity-assessment.ts");
const copilotModel = await load("../src/lib/opportunity-copilot.ts", { "./match-reasons": await load("../src/lib/match-reasons.ts") });
const featureFlags = await load("../src/lib/feature-flags.ts");
const profileSkillsApi = await load("../src/lib/profile-skills.ts");
const detailView = await load("../src/components/jobs/opportunity-detail-view.tsx", {
  "react/jsx-runtime": runtime, "next/link": { default: "Link" },
  "@/components/jobs/match-requirements": { RequirementList: "RequirementList", MatchChips: "MatchChips" },
  "@/lib/job-description": await load("../src/lib/job-description.ts"),
  "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" },
  "@/components/jobs/eligibility-badge": { EligibilityBadge: "EligibilityBadge" },
  "@/components/jobs/match-score": { MatchScore: "MatchScore" },
  "@/components/jobs/tailoring-entry-point": { TailoringEntryPoint: "TailoringEntryPoint" },
  "@/components/jobs/extension-autofill": { ExtensionAutofill: "ExtensionAutofill" },
  "@/components/applications/application-controls": { ApplicationControls: "ApplicationControls" },
  "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }), "@/components/ui/button": { Button: "Button" },
  "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"), "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunityTypeLabel: (type) => type, hiringAllYearLabel: (await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) })).hiringAllYearLabel },
  "@/lib/profile-skills": profileSkillsApi,
  "@/lib/opportunity-copilot": copilotModel,
  "@/components/jobs/opportunity-details": detailUi,
});

async function fixture(request, user) {
  const calls = [];
  const invalidated = [];
  const account = { requireCompletedAccount: async () => ({ api: { request: async (path, init) => {
    calls.push([path, init]);
    return request(path, init);
  } }, profile: { open_to_relocation: false }, ...(user && { user }) }) };
  const action = await load(jobs + "save-action.ts", {
    "next/cache": { revalidatePath: (path) => invalidated.push(path) },
    "@/lib/auth/account": account, "@/lib/api/client": { ApiError },
  });
  const continuation = await load(jobs + "load-more-action.ts", {
    "@/lib/auth/account": account, "@/lib/jobs-url": jobsUrl,
  });
  const { JobsListing } = await load(jobs + "jobs-listing.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/lib/auth/account": account, "@/lib/account-name": await load("../src/lib/account-name.ts"),
    "@/lib/api/catalog": { getPublicCounts: async () => { globalThis.__countsCalls = (globalThis.__countsCalls ?? 0) + 1; return globalThis.__catalogCounts ?? { types: { internship: 81 }, countries: { DE: 51, NL: 30 }, remote: 0 }; } },
    "@/lib/explore-filters": await load("../src/lib/explore-filters.ts", { "./landing-map": await load("../src/lib/landing-map.ts"), "./opportunities": await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) }) }),
    "@/components/workspace/recommended-feed": { RecommendedFeed: "JobsList" },
    "@/components/profile/relocation-toggle": { RelocationToggle: "RelocationToggle" },
    "@/components/navigation/account-avatar": { ProfileAvatarLink: "ProfileAvatarLink" },
    "@/components/jobs/jobs-search": { JobsSearch: "JobsSearch" },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/ui/empty-state": { EmptyState: "Empty" }, "@/components/ui/error-state": { ErrorState: "Error" },
    "./save-action": action,
    "./load-more-action": continuation,
    "./saved-search-actions": { savedSearchAction() {} }, "@/components/jobs/saved-searches": { SavedSearches: "SavedSearches" }, "@/components/jobs/sort-select": { SortSelect: "SortSelect" },
    "./assessment-action": { loadOpportunityAssessment() {}, loadOpportunityCatalog() {} },
    "@/lib/feature-flags": featureFlags,
    "@/lib/profile-skills": profileSkillsApi,
    "@/lib/jobs-url": jobsUrl,
  });
  const page = props => JobsListing({ ...props, kind: "internship" });
  return { calls, invalidated, save: action.saveOpportunity, visit: async (query = {}) => nodes(await page({ searchParams: Promise.resolve(query) })) };
}

test("the Jobs header shows the account avatar as the Your profile link at every width, with no text link", async () => {
  const empty = async () => ({ items: [], total: 0, page: 1, page_size: 20 });
  for (const [user, email, imageUrl] of [
    [{ id: "u1", email: "ana@example.invalid", emailAddress: "ana@example.invalid", avatarUrl: "https://lh3.googleusercontent.com/a/ana" }, "ana@example.invalid", "https://lh3.googleusercontent.com/a/ana"],
    [{ id: "u2", email: "Your account", emailAddress: null, avatarUrl: null }, null, null], // no address: the avatar shows the profile icon, not "Y"
    [undefined, undefined, undefined],
  ]) {
    const tree = await (await fixture(empty, user)).visit();
    assert.ok(!tree.some((node) => node.type === "Link" && node.props.href === "/profile"), "no separate text link");
    const avatars = tree.filter((node) => node.type === "ProfileAvatarLink");
    assert.equal(avatars.length, 1, "one avatar link, desktop and mobile");
    assert.deepEqual(avatars[0].props, { email, name: null, imageUrl }, "the profile picture, else the initial, from the verified user (no saved name here)");
    const row = tree.find((node) => node.type === "div" && [node.props.children].flat().some((child) => child?.type === "RelocationToggle"));
    assert.ok([row.props.children].flat().includes(avatars[0]), "next to Open to internships abroad");
  }
});

const queryOf = (href) => Object.fromEntries(new URL(href, "https://fixture.invalid").searchParams);
const tab = (tree, label) => tree.find((node) => node.type === "Link" && node.props.children === label);
const list = (tree) => tree.find((node) => node.type === "JobsList")?.props;
// Minimal stateful useState: call reset() before each render so hooks keep their slots.
function selectionState() {
  const slots = [];
  let cursor = 0;
  return {
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], (next) => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }];
    },
    reset() { cursor = 0; },
  };
}

/** Minimal document/window for the Jobs panel: keydown listeners, an open-dialog query and the desktop media query. */
function installDom(t, { desktop = true } = {}) {
  const listeners = new Set();
  const state = { desktop, dialogOpen: false };
  const previous = { document: globalThis.document, window: globalThis.window };
  globalThis.document = {
    addEventListener: (type, listener) => { if (type === "keydown") listeners.add(listener); },
    removeEventListener: (type, listener) => { if (type === "keydown") listeners.delete(listener); },
    querySelector: (selector) => selector === "dialog[open]" && state.dialogOpen ? {} : null,
  };
  globalThis.window = { matchMedia: (query) => { assert.equal(query, "(min-width: 1280px)"); return { matches: state.desktop }; } };
  t.after(() => { globalThis.document = previous.document; globalThis.window = previous.window; });
  return {
    state,
    get listeners() { return listeners.size; },
    keydown(key) {
      const event = { key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      for (const listener of [...listeners]) listener(event);
      return event;
    },
  };
}

/** A fake list element whose card buttons record focus. */
function fakeList(ids, focused) {
  const buttons = ids.map((opportunityId) => ({ dataset: { opportunityId }, closest: () => null, focus(options) { focused.push({ id: opportunityId, options }); } }));
  return { querySelectorAll: (selector) => { assert.equal(selector, "[data-opportunity-id]"); return buttons; } };
}

async function searchFixture(initial) {
  const history = [];
  const states = [];
  let cursor = 0;
  let id = 0;
  const { JobsSearch } = await load("../src/components/jobs/jobs-search.tsx", {
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useId: () => "jobs-" + ++id,
      useState: (initialValue) => {
        const slot = cursor++;
        if (!(slot in states)) states[slot] = initialValue;
        return [states[slot], (next) => { states[slot] = typeof next === "function" ? next(states[slot]) : next; }];
      },
    },
    "react/jsx-runtime": runtime, "next/navigation": { useRouter: () => ({ push: (url) => history.push(url) }) },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/drawer": { Drawer: "Drawer" },
    "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/ui/select": { Select: "Select" }, "@/components/ui/flag": { Flag: "Flag" },
    "@/components/ui/search-bar": await load("../src/components/ui/search-bar.tsx", { "react/jsx-runtime": runtime, "@/components/ui/icon": { Icon: "Icon" } }),
  });
  function render(props = initial) {
    id = 0;
    cursor = 0;
    return nodes(expand(JobsSearch({ navigationKey: "/jobs", ...props })));
  }
  const input = () => render().find((node) => node.props.role === "combobox").props;
  return { history, render, input };
}

const submit = { preventDefault() {} };
const keyEvent = (key) => ({ ...submit, key, nativeEvent: { isComposing: false } });
const change = (value) => ({ target: { value } });

test("every drawer filter reaches the URL and the API; unknown parameters are ignored", async () => {
  const app = await fixture((path) => path.endsWith("/applications") ? { items: [] } : { items: [], page_size: 12, total: 0 });
  const live = { country: "DE", degree_level: "master", study_year: "1" };
  const extra = { work_model: "remote", schedule: "part_time", field: "data", posted_within: "7", no_experience: "true" };
  const page = await app.visit({ q: "python", ...live, ...extra, posted_after: "2026-11-01", industry_id: "unknown", work_model_legacy: "x" });
  const search = page.find((node) => node.type === "JobsSearch").props;
  assert.deepEqual(search.applied, { ...live, location: "", ...extra, include_ineligible: "" });
  const request = queryOf(app.calls.find(([path]) => path.includes("opportunities/recommended?"))[0]);
  assert.deepEqual(request, { ...live, ...extra, opportunity_type: "internship", is_active: "true", page: "1", page_size: "12", search: "python" });
  // Sorting travels the same way, and the selector keeps the other parameters.
  const sorted = await app.visit({ q: "python", ...live, sort: "recent" });
  assert.equal(queryOf(app.calls.filter(([path]) => path.includes("opportunities/recommended?")).at(-1)[0]).sort, "recent");
  const selector = sorted.find((node) => node.type === "SortSelect").props;
  assert.equal(selector.sort, "recent");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(selector.params)), { view: "recommended", q: "python", page: "1", ...live, sort: "recent" });
  const unsorted = await app.visit({ sort: "random" });
  assert.equal(unsorted.find((node) => node.type === "SortSelect")?.props.sort ?? "", "");
  // Invalid values never reach the API.
  const bad = await app.visit({ work_model: "office", schedule: "weekends", field: "law", posted_within: "2", no_experience: "yes" });
  assert.deepEqual(bad.find((node) => node.type === "JobsSearch").props.applied,
    { country: "", location: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "", include_ineligible: "" });

  const box = await searchFixture({ ...search, applied: { country: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "" } });
  const trigger = () => box.render().find((node) => node.props["aria-haspopup"] === "dialog");
  trigger().props.onClick();
  const drawer = () => box.render().find((node) => node.type === "Drawer").props.children;
  const radio = (name, value) => nodes(drawer()).find((node) => node.type === "input" && node.props.name === name && node.props.value === value);
  radio("work_model", "hybrid").props.onChange();
  radio("schedule", "full_time").props.onChange();
  radio("posted_within", "30").props.onChange();
  nodes(drawer()).find((node) => node.type === "Select" && node.props.label === "Industry").props.onChange(change("software"));
  nodes(drawer()).find((node) => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } });
  drawer().props.onSubmit(submit);
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "python", work_model: "hybrid", schedule: "full_time", field: "software", posted_within: "30", no_experience: "true" });
  const chips = await searchFixture({ ...search, applied: { ...live, ...extra } });
  assert.ok(chips.render().find((node) => node.props["aria-haspopup"] === "dialog").props.children.flat().includes(" (7)"));
  chips.render().find((node) => node.props["aria-label"] === "Remove filter: Remote").props.onClick();
  assert.equal(queryOf(chips.history.at(-1)).work_model, undefined);
});


test("not-eligible roles are a Filters checkbox, not a link beside Sort by; old URLs keep working", async () => {
  const app = await fixture((path) => path.endsWith("/applications") ? { items: [] } : { items: [], page_size: 12, total: 0 });
  const note = (page) => page.find((node) => node.type === "p" && node.props.className === "metadata-text").props.children;
  const off = await app.visit({ q: "python" });
  assert.equal(queryOf(app.calls.at(-1)[0]).include_ineligible, undefined);
  assert.ok(!off.some((node) => node.type === "Link" && /^(All opportunities|Only my matches)$/.test(String(node.props.children))), "no list-mode link next to Sort by");
  assert.equal(note(off), "Ranked across all matching opportunities.");
  // An existing URL still turns it on, and the API still gets the same parameter.
  const on = await app.visit({ q: "python", include_ineligible: "true", sort: "deadline" });
  assert.equal(queryOf(app.calls.filter(([path]) => path.includes("recommended?")).at(-1)[0]).include_ineligible, "true");
  const search = on.find((node) => node.type === "JobsSearch").props;
  assert.equal(search.applied.include_ineligible, "true");
  assert.equal(search.sort, "deadline");
  assert.equal(note(on), "Closing soonest first. Includes roles you're not eligible for.", "a chosen sort mixes them in, so it does not say listed last");
  const ranked = await app.visit({ include_ineligible: "true" });
  assert.equal(note(ranked), "Includes roles you're not eligible for, listed last.");
  assert.ok(!ranked.some((node) => node.type === "Link" && /^(All opportunities|Only my matches)$/.test(String(node.props.children))));
});

test("the eligibility checkbox applies with the search, filters and sort, shows as a removable chip and clears with the rest", async () => {
  const none = { country: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "", include_ineligible: "" };
  const box = await searchFixture({ search: "python", sort: "recent", applied: { ...none, work_model: "remote" } });
  const trigger = () => box.render().find((node) => node.props["aria-haspopup"] === "dialog");
  const drawer = () => box.render().find((node) => node.type === "Drawer");
  const label = (node) => [node.props.children].flat(Infinity).filter((part) => typeof part === "string").join("").trim();
  const checkbox = () => {
    const holder = nodes(drawer().props.children).find((node) => node.type === "label" && label(node) === "Include roles I'm not eligible for");
    return nodes(holder).find((node) => node.type === "input").props;
  };
  trigger().props.onClick();
  const hint = nodes(drawer().props.children).find((node) => node.props?.id === checkbox()["aria-describedby"]);
  assert.equal(hint.props.children, "Shown last when sorted by best match.");
  assert.equal(checkbox().type, "checkbox");
  assert.equal(checkbox().checked, false);
  checkbox().onChange({ target: { checked: true } });
  drawer().props.children.props.onSubmit(submit);
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "python", work_model: "remote", include_ineligible: "true", sort: "recent" });

  const chips = await searchFixture({ search: "python", sort: "recent", applied: { ...none, work_model: "remote", include_ineligible: "true" } });
  const count = chips.render().find((node) => node.props["aria-haspopup"] === "dialog").props.children.flat().join("");
  assert.ok(count.includes(" (2)"), "counted on the Filters button");
  chips.render().find((node) => node.props["aria-label"] === "Remove filter: Including roles you're not eligible for").props.onClick();
  assert.deepEqual(queryOf(chips.history.at(-1)), { q: "python", work_model: "remote", sort: "recent" });
  // Clear filters drops it with the other filters but keeps the keyword and the order.
  chips.render().find((node) => node.type === "Button" && node.props.children === "Clear filters").props.onClick();
  assert.deepEqual(queryOf(chips.history.at(-1)), { q: "python", sort: "recent" });
  chips.render().find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  const footer = nodes(chips.render().find((node) => node.type === "Drawer").props.footer);
  footer.find((node) => node.type === "Button" && node.props.children === "Clear filters").props.onClick();
  const reopened = nodes(chips.render().find((node) => node.type === "Drawer").props.children);
  const box2 = reopened.find((node) => node.type === "input" && node.props["aria-describedby"]);
  assert.equal(box2.props.checked, false, "the drawer's Clear filters unticks it too");
});


test("suggestions are case-insensitive, prioritize prefixes, and only search on selection or submit", async () => {
  const applied = { country: "DE", degree_level: "master", study_year: "1" };
  const box = await searchFixture({ search: "", applied });
  const options = () => box.render().filter((node) => node.props.role === "option");
  box.input().onChange(change("SOFT"));
  assert.deepEqual(options().map((item) => item.props.children), ["Software Engineering", "Embedded Systems Engineering"]);
  assert.deepEqual(box.history, []);
  box.input().onKeyDown(keyEvent("ArrowUp"));
  assert.equal(options().at(-1).props["aria-selected"], true);
  box.input().onKeyDown(keyEvent("Escape"));
  assert.equal(box.input()["aria-expanded"], false);
  assert.deepEqual(box.history, []);
  box.input().onChange(change("FIRMWARE"));
  assert.equal(options()[0].props.children, "Embedded Systems Engineering");
  box.input().onKeyDown(keyEvent("ArrowDown"));
  box.input().onKeyDown(keyEvent("Enter"));
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "embedded", ...applied });
  box.input().onChange(change("swe"));
  options()[0].props.onClick();
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "software", ...applied });
  box.input().onChange(change("unlisted term"));
  assert.equal(options().length, 0);
  box.render().find((node) => node.type === "form" && node.props.action === "/jobs").props.onSubmit(submit);
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "unlisted term", ...applied });
  box.input().onChange(change("a"));
  assert.ok(options().length <= 5);
  const historyPage = { search: "software", applied, navigationKey: "/jobs?q=software&page=2" };
  box.render(historyPage);
  const restoredInput = box.render(historyPage).find((node) => node.props.role === "combobox");
  assert.equal(restoredInput.props.value, "software");
  assert.equal(restoredInput.props["aria-expanded"], false);
});

test("drawer drafts are discarded on close and academic selections submit distinct A7 pairs", async () => {
  const applied = { country: "DE", degree_level: "bachelor", study_year: "1" };
  const box = await searchFixture({ search: "python", applied });
  const trigger = () => box.render().find((node) => node.props["aria-haspopup"] === "dialog");
  const drawer = () => box.render().find((node) => node.type === "Drawer").props;
  const select = (label) => nodes(drawer().children).find((node) => node.type === "Select" && node.props.label === label);
  assert.ok(trigger().props.children.flat().includes(" (2)"));
  trigger().props.onClick();
  assert.equal(drawer().size, "skills");
  assert.equal(drawer().open, true);
  const study = select("Study year");
  assert.deepEqual(nodes(study).filter((node) => node.type === "option").slice(1, 7).map((node) => node.props.children), [
    "Undergraduate first year", "Undergraduate second year", "Undergraduate third year", "Undergraduate fourth year", "Master’s first year", "Master’s second year",
  ]);
  select("Country").props.onChange(change("NL"));
  select("Study year").props.onChange(change("master:1"));
  assert.deepEqual(box.history, []);
  drawer().onClose();
  trigger().props.onClick();
  assert.equal(select("Country").props.value, "DE");
  assert.equal(select("Study year").props.value, "bachelor:1");
  drawer().children.props.onSubmit(submit);
  trigger().props.onClick();
  select("Study year").props.onChange(change("master:1"));
  drawer().children.props.onSubmit(submit);

  const app = await fixture((path) => path.endsWith("/applications") ? { items: [] } : { items: [], page_size: 12, total: 0 });
  for (const [index, degree] of ["bachelor", "master"].entries()) {
    await app.visit(queryOf(box.history[index]));
    assert.deepEqual(queryOf(app.calls.filter(([path]) => path.includes("opportunities/recommended?")).at(-1)[0]), {
      opportunity_type: "internship", is_active: "true", page: "1", page_size: "12",
      search: "python", country: "DE", degree_level: degree, study_year: "1",
    });
  }
  trigger().props.onClick();
  nodes(drawer().footer).find((node) => node.props.children === "Clear filters").props.onClick();
  assert.equal(box.history.length, 2);
  assert.equal(select("Study year").props.value, ":");
  assert.equal(select("Country").props.value, "");
  drawer().children.props.onSubmit(submit);
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "python" });
});

test("removing an applied filter keeps the keyword and other filters and resets pagination", async () => {
  const applied = { country: "DE", degree_level: "master", study_year: "1" };
  const box = await searchFixture({ search: "quant", applied, navigationKey: "/jobs?q=quant&page=3" });
  const click = (label) => box.render().find((node) => node.props["aria-label"]?.startsWith(label)).props.onClick();
  click("Remove country filter");
  click("Remove education filter");
  assert.deepEqual(box.history.map(queryOf), [
    { q: "quant", degree_level: "master", study_year: "1" },
    { q: "quant", country: "DE" },
  ]);
  const app = await fixture((path) => path.endsWith("/applications") ? { items: [] } : { items: [], page_size: 12, total: 0 });
  await app.visit(queryOf(box.history[0]));
  const catalog = app.calls.find(([path]) => path.includes("opportunities/recommended?"))[0];
  assert.deepEqual(queryOf(catalog), {
    opportunity_type: "internship", is_active: "true", page: "1", page_size: "12",
    search: "quant", degree_level: "master", study_year: "1",
  });
});

test("Jobs links preserve q/page across views and Recommended ignores legacy types", async () => {
  const saved = row("saved", { id: "different", title: "Inactive research", opportunity_type: "research" });
  const tracked = [saved, ...["applied", "interview", "offer"].map((status) =>
    row(status, { ...opportunity, id: status })), row("rejected")];
  const app = await fixture((path) => {
    if (path.endsWith("/applications")) return { items: tracked };
    if (path.endsWith("/match")) return { score: 42 };
    return { items: [{ opportunity, match: { score: 42 }, eligibility: { status: "unknown", reasons: [] } }], page_size: 12, total: 36 };
  });
  const search = "  C++ & Python  ";
  // `location` is the legacy free-text filter: still read from old links and sent to the API, never shown.
  const filters = { country: "NL", location: "Berlin & Paris", degree_level: "bachelor", study_year: "2" };
  const recommended = await app.visit({ q: search, page: "2", type: ["job", "hackathon"], ...filters });
  assert.deepEqual(queryOf(app.calls.find(([path]) => path.includes("opportunities/recommended?"))[0]), {
    opportunity_type: "internship", is_active: "true", page: "2", page_size: "12", search: "C++ & Python", ...filters,
  });
  assert.equal(tab(recommended, "Recommended").props["aria-current"], "page");
  assert.equal(list(recommended).items[0].match.score, 42);
  assert.ok(app.calls.every(([path]) => !path.endsWith("/match")), "ranking arrives from the global endpoint without per-page scoring calls");
  assert.equal(list(recommended).items[0].status, "rejected");
  assert.ok(!tab(recommended, "Next page"));
  assert.ok(!tab(recommended, "Previous page"));
  assert.deepEqual(list(recommended).pagination, { page: 2, pageSize: 12, total: 36 });
  await list(recommended).loadMore(3);
  assert.deepEqual(queryOf(app.calls.filter(([path]) => path.includes("opportunities/recommended?")).at(-1)[0]), {
    opportunity_type: "internship", is_active: "true", page: "3", page_size: "12", search: "C++ & Python", ...filters,
  });
  const discovery = recommended.find((node) => node.type === "JobsSearch").props;
  assert.deepEqual(discovery.applied, { country: "NL", location: "Berlin & Paris", degree_level: "bachelor", study_year: "2", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "", include_ineligible: "" }, "the older location travels with the Filters next to the country");
  assert.equal(discovery.search, search);
  app.calls.length = 0;
  const savedQuery = queryOf(tab(recommended, "Saved").props.href);
  const savedPage = await app.visit(savedQuery);
  assert.deepEqual(list(savedPage).items.map((item) => item.opportunity.title), ["Inactive research"]);
  assert.equal(list(savedPage).saveAction, undefined);
  assert.ok(!savedPage.some((node) => node.type === "JobsSearch"));
  const appliedPage = await app.visit(queryOf(tab(savedPage, "Applied").props.href));
  for (const [active, screen] of [["Recommended", recommended], ["Saved", savedPage], ["Applied", appliedPage]]) {
    const track = screen.find((node) => node.props["aria-label"] === "Job lists");
    assert.match(track.props.className, /segmented-track/);
    const tabs = nodes(track).filter((node) => node.type === "Link");
    assert.deepEqual(tabs.map((node) => node.props.children), ["Recommended", "Saved", "Applied"]);
    assert.ok(tabs.every((node) => node.props.className === "segmented-link"));
    assert.deepEqual(tabs.filter((node) => node.props["aria-current"] === "page").map((node) => node.props.children), [active]);
    assert.ok(screen.indexOf(track) < screen.findIndex((node) => node.props.className?.includes("tabular-nums")));
  }
  assert.ok(recommended.findIndex((node) => node.type === "JobsSearch") <
    recommended.findIndex((node) => node.props["aria-label"] === "Job lists"));
  assert.deepEqual(list(appliedPage).items.map((item) => item.status), ["applied", "interview", "offer", "rejected"]);
  assert.ok(!appliedPage.some((node) => node.type === "JobsSearch"));
  assert.ok(app.calls.every(([path]) => path === "/api/v1/applications"));
  assert.deepEqual(queryOf(tab(appliedPage, "Recommended").props.href), { view: "recommended", q: search, page: "2", ...filters });
  const restored = await app.visit(queryOf(tab(appliedPage, "Recommended").props.href));
  assert.deepEqual(restored.find((node) => node.type === "JobsSearch").props, discovery);
  const listingQuery = () => queryOf(app.calls.filter(([path]) => path.includes("opportunities/recommended?")).at(-1)[0]);
  const fixed = { opportunity_type: "internship", is_active: "true", page: "1", page_size: "12" };
  await app.visit({ q: "engineer", ...filters, location: "  Bucharest  " });
  assert.deepEqual(listingQuery(), { ...fixed, ...filters, location: "Bucharest", search: "engineer" });
  await app.visit();
  assert.deepEqual(listingQuery(), fixed);
  await app.visit({ view: "unknown", q: "   ", page: "0", type: "job", opportunity_type: "job",
    is_active: "false", location: ["Berlin", "Paris"], degree_level: "doctorate", study_year: "7" });
  assert.deepEqual(listingQuery(), fixed);
});

test("each view has distinct empty/error copy and retry keeps URL state", async () => {
  let fail = false;
  const app = await fixture((path) => {
    if (fail) throw new ApiError(503, "network_error");
    return path.endsWith("/applications") ? { items: [] } : { items: [], page_size: 12, total: 0 };
  });
  const empty = [];
  const errors = [];
  for (const view of ["recommended", "saved", "applied"]) {
    fail = false;
    empty.push((await app.visit({ view })).find((node) => node.type === "Empty").props.title);
    fail = true;
    const errored = await app.visit({ view, q: "python", page: "3", location: "Berlin", degree_level: "both", study_year: "6" });
    const error = errored.find((node) => node.type === "Error");
    errors.push(error.props.title);
    const inputs = nodes(error.props.action).filter((node) => node.type === "input");
    assert.deepEqual(Object.fromEntries(inputs.map(({ props }) => [props.name, String(props.value)])),
      { view, q: "python", page: "3", location: "Berlin", degree_level: "both", study_year: "6" });
  }
  assert.equal(new Set(empty).size, 3);
  assert.equal(new Set(errors).size, 3);
});

test("Save posts only saved status, persists on a fresh Saved read, and a repeat is read-only", async () => {
  const records = [];
  const app = await fixture((path, init) => {
    assert.equal(path, "/api/v1/applications");
    if (!init) return { items: records };
    assert.deepEqual(init, { method: "POST", body: { opportunity_id: id, status: "saved" } });
    const saved = row("saved");
    records.push(saved);
    return saved;
  });
  assert.deepEqual(await app.save(id), { status: "saved" });
  assert.deepEqual(app.invalidated, ["/jobs", "/applications"]);
  const fresh = await app.visit({ view: "saved" });
  assert.equal(list(fresh).items[0].opportunity.id, id);
  assert.deepEqual(await app.save(id), { status: "saved" });
  assert.equal(app.calls.filter(([, init]) => init).length, 1);
});

test("Save reconciles a conflict with existing saved or applied status without writing history", async () => {
  for (const status of ["saved", "interview"]) {
    const existing = row(status);
    const snapshot = structuredClone(existing);
    let records = [];
    const app = await fixture((_, init) => {
      if (!init) return { items: records };
      assert.equal(init.method, "POST");
      records = [existing];
      throw new ApiError(409, "api_error");
    });
    assert.deepEqual(await app.save(id), { status });
    assert.deepEqual(app.calls.map(([, init]) => init?.method ?? "GET"), ["GET", "POST", "GET"]);
    assert.deepEqual(existing, snapshot);
  }
  const app = await fixture(() => ({ items: [row("applied")] }));
  assert.deepEqual(await app.save(id), { status: "applied" });
  assert.deepEqual(app.calls.map(([, init]) => init?.method ?? "GET"), ["GET"]);
});

test("unconfirmed saves remain retryable, including failed conflict reconciliation", async () => {
  for (const failure of ["read", "post", "conflict", "conflict-read", "malformed"]) {
    let retry = false;
    let readCount = 0;
    const app = await fixture((_, init) => {
      if (!init) {
        readCount += 1;
        if (!retry && (failure === "read" || (failure === "conflict-read" && readCount === 2))) throw new ApiError(503, "network_error");
        return { items: [] };
      }
      if (retry) return row("saved");
      if (failure === "malformed") return { ...row("saved"), opportunity_id: "wrong" };
      throw new ApiError(failure.startsWith("conflict") ? 409 : 503, "api_error");
    });
    const failed = await app.save(id);
    assert.match(failed.error, /try again/i);
    assert.equal("status" in failed, false);
    assert.deepEqual(app.invalidated, []);
    retry = true;
    assert.deepEqual(await app.save(id), { status: "saved" });
  }
});

test("the card shows pending, blocks repeated clicks, and only displays the confirmed status", async () => {
  let transition;
  const hooks = selectionState();
  const lock = { current: new Set() };
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: {
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useState: hooks.useState,
      useRef: (initial) => initial instanceof Set ? lock : { current: initial },
      useEffect: () => {},
    },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"), "react/jsx-runtime": runtime, "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: () => ({}), postedLabel: (value) => value === "2026-11-10T00:00:00" ? "Posted 26 days ago" : undefined },
    "@/components/applications/application-controls": { ApplicationControls: "ApplicationControls" },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/jobs/match-score": { MatchScore: "MatchScore" },
    "@/components/jobs/eligibility-badge": { EligibilityBadge: "EligibilityBadge" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/tailoring-entry-point": { TailoringEntryPoint: "TailoringEntryPoint" },
    "@/components/jobs/opportunity-details": detailUi, "next/link": { default: "Link" },
    "@/components/jobs/opportunity-detail-view": detailView,
    "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
  });
  let complete;
  let attempts = 0;
  let applications = [];
  const saveAction = () => {
    attempts += 1;
    return new Promise((resolve) => { complete = resolve; });
  };
  const renderJobs = () => {
    hooks.reset();
    return nodes(RecommendedJobs({ items: [{ opportunity, match: null, status: applications[0]?.status }], applications, saveAction }));
  };
  renderJobs().find((node) => node.type === "JobCard").props.onSelect();
  const render = (detail = false) => {
    const tree = renderJobs();
    const control = detail
      ? tree.find((node) => node.type === detailView.OpportunityDetailView).props.saveControl
      : tree.find((node) => node.type === "JobCard").props.action;
    return nodes(control.type(control.props));
  };
  assert.equal(render(true).find((node) => node.type === "Button").props.size, "md");
  assert.equal(render(true).find((node) => node.type === "Icon").props.name, "bookmark");
  const firstClick = render().find((node) => node.type === "Button").props.onClick;
  transition = firstClick();
  await render(true).find((node) => node.type === "Button").props.onClick();
  assert.equal(attempts, 1);
  assert.equal(render().find((node) => node.type === "Button").props.disabled, true);
  assert.equal(render(true).find((node) => node.type === "Button").props.disabled, true);
  assert.ok(!render().some((node) => node.type === "Badge"));
  complete({ error: "Try again." });
  await transition;
  assert.equal(render().find((node) => node.props.role === "alert").props.children, "Try again.");
  transition = render(true).find((node) => node.type === "Button").props.onClick();
  complete({ status: "offer" });
  await transition;
  assert.equal(render().find((node) => node.type === "Badge").props.children, "offer");
  assert.ok(!render().some((node) => node.type === "Button"));
  applications = [row("interview")];
  assert.equal(render(true).find((node) => node.type === "Badge").props.children, "interview");
  applications = [];
  assert.ok(render(true).some((node) => node.type === "Button"));
});

test("Recommended preserves API ranking even when a later card has a higher score", async () => {
  const other = { ...opportunity, id: "00000000-0000-4000-8000-000000000002" };
  const ranked = [
    { opportunity, match: { score: 20 }, eligibility: { status: "eligible", reasons: [] } },
    { opportunity: other, match: { score: 49 }, eligibility: { status: "unknown", reasons: [] } },
  ];
  const app = await fixture((path) => path === "/api/v1/applications"
    ? { items: [row("applied", other)] }
    : { items: ranked, total: 30, page_size: 12 });
  const page = await app.visit({ q: "engineer", page: "2" });
  assert.deepEqual(list(page).items.map((item) => item.opportunity.id), [opportunity.id, other.id]);
  assert.equal(list(page).items[1].status, "applied");
  assert.equal(list(page).applications[0].opportunity_id, other.id);
  assert.equal(typeof list(page).loadAssessment, "function");
  assert.equal(app.calls.filter(([path]) => path.includes("/recommended?")).length, 1);
  assert.ok(app.calls.every(([path]) => !path.endsWith("/match")));
});

test("cards omit unknown metadata and keep official links, selection and Save independent", async () => {
  const hooks = selectionState();
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot(), useState: hooks.useState, useEffect: () => {}, useRef: (current) => ({ current }) },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"), "react/jsx-runtime": runtime, "@/lib/opportunities": {
      NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: (job) => ({ title: job.title, company: "Fixture" }), opportunityTypeLabel: (type) => type,
      postedLabel: (value) => value === "2026-11-10T00:00:00" ? "Posted 26 days ago" : undefined,
    },
    "@/components/applications/application-controls": { ApplicationControls: "ApplicationControls" },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/jobs/match-score": { MatchScore: "MatchScore" },
    "@/components/jobs/eligibility-badge": { EligibilityBadge: "EligibilityBadge" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/tailoring-entry-point": { TailoringEntryPoint: "TailoringEntryPoint" },
    "@/components/jobs/opportunity-details": detailUi, "next/link": { default: "Link" },
    "@/components/jobs/opportunity-detail-view": detailView,
    "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
  });
  const saveAction = () => { throw new Error("Rendering a link must not save"); };
  const listings = [
    { opportunity: { ...opportunity, deadline: "2026-12-20T00:00:00Z", posted_at: "2026-11-10T00:00:00", degree_level: "both", study_year: [2, 3] }, match: null },
    { opportunity: { ...opportunity, id: "unknown", url: "https://user:pass@example.invalid", deadline: null, posted_at: "invalid", degree_level: null, study_year: [], graduation_year: 2027 }, match: null },
    { opportunity: row("offer", { ...opportunity, id: "tracked" }).opportunity, status: "offer", match: null },
  ];
  const context = "view=applied&q=robotics&location=Berlin&degree_level=master&study_year=1&page=2";
  const logoFixture = "/company-logos/example.png";
  const trackedProps = { items: [{ ...listings[2], companyLogoUrl: logoFixture }], detailContext: context,
    children: jsx("h1", { children: "Search this catalog" }) };
  hooks.reset();
  nodes(RecommendedJobs(trackedProps)).find((node) => node.type === "JobCard").props.onSelect();
  hooks.reset();
  const trackedTree = nodes(RecommendedJobs(trackedProps));
  assert.ok(trackedTree.findIndex(node => node.type === "h1") >= 0);
  assert.ok(trackedTree.findIndex(node => node.type === "h1") < trackedTree.findIndex(node => node.type === "JobCard"));
  assert.equal(trackedTree.find((node) => node.type === "JobCard").props.job.companyLogoUrl, logoFixture);
  const briefs = trackedTree.filter((node) => node.type === detailView.OpportunityDetailView);
  assert.equal(briefs.length, 2, "desktop panel and mobile drawer share the same brief");
  for (const { type: Brief, props } of briefs) {
    const brief = nodes(Brief(props));
    const link = tab(brief, "View full details");
    assert.equal(link.props.href, "/opportunities/tracked?" + context);
    assert.deepEqual(brief.find((node) => node.type === "CompanyAvatar").props, { companyName: undefined, initials: "–", logoUrl: logoFixture });
  }
  hooks.reset();
  const [known, unknown, tracked] = nodes(RecommendedJobs({ items: listings, saveAction }))
    .filter((node) => node.type === "JobCard").map((node) => node.props);
  assert.deepEqual(known.metadata, [
    { label: "Deadline", value: "20/12/2026" },
    { label: "Published", value: "Posted 26 days ago", hideLabel: true },
    { label: "Degree level", value: "Bachelor’s or master’s" },
    { label: "Study year", value: "2, 3" },
  ]);
  assert.deepEqual(unknown.metadata, [{ label: "Deadline", value: "No deadline stated", muted: true }], "a missing deadline is stated, other unknown fields are left out");
  assert.equal(unknown.officialUrl, null);
  assert.equal(tracked.officialUrl, null);
  assert.equal(tracked.job.initials, "–");
  assert.equal(tracked.action.props.status, "offer");
  assert.equal(typeof known.action.props.onSave, "function");

  const { JobCard } = await load("../src/components/jobs/job-card.tsx", {
    "react/jsx-runtime": runtime, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "./opportunity-card-content": { OpportunityCardContent: "Content", opportunityCardClasses: () => "group relative" },
  });
  let selections = 0;
  const card = nodes(JobCard({ ...known, onSelect: () => { selections += 1; } }));
  const link = card.find((node) => node.type === "a");
  const content = card.find((node) => node.type === "Content");
  assert.equal(link.props.href, opportunity.url);
  assert.equal(link.props.target, "_blank");
  assert.equal(link.props.rel, "noopener noreferrer");
  assert.equal(link.props.onClick, undefined);
  assert.match(link.props.className, /relative z-10/);
  assert.ok(nodes(link).some((node) => node.props.name === "external-link"));
  assert.equal(content.props.action, known.action);
  nodes(content.props.heading).find((node) => node.type === "button").props.onClick();
  assert.equal(selections, 1);
});

test("company avatars keep a fixed frame, reject unsupported URLs and recover when the logo changes", async () => {
  const avatarJsx = (type, props, key) => ({ type, props, key });
  const failures = new Map();
  let rendering;
  const mark = await load("../src/components/jobs/company-mark.tsx", { "react/jsx-runtime": runtime });
  const { CompanyAvatar } = await load("../src/components/jobs/company-avatar.tsx", {
    "react/jsx-runtime": { jsx: avatarJsx, jsxs: avatarJsx },
    "next/image": { default: "Image" }, "./company-mark": mark,
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot(), useState: (initial) => {
      const key = rendering;
      return [failures.get(key) ?? initial, (value) => failures.set(key, value)];
    } },
  });
  function mount(props) {
    const avatar = CompanyAvatar(props);
    rendering = avatar.key;
    const frame = avatar.type(avatar.props);
    return typeof frame.type === "function" ? frame.type(frame.props) : frame;
  }
  const first = "/company-logos/example.png";
  const second = "/company-logos/other.webp";
  const frame = mount({ companyName: "Example", initials: "EX", logoUrl: first, size: "sm" });
  const supplied = frame.props.children;
  assert.equal(supplied.type, "Image");
  assert.equal(supplied.props.src, first);
  assert.equal(supplied.props.alt, "");
  assert.equal(supplied.props.width, 48);
  assert.match(supplied.props.className, /object-contain/);
  assert.match(frame.props.className, /\bsize-12\b/);
  supplied.props.onError();
  const failed = mount({ companyName: "Example", initials: "EX", logoUrl: first, size: "sm" });
  assert.equal(failed.props.children, "EX");
  assert.match(failed.props.className, /\bsize-12\b/);
  assert.equal(mount({ companyName: "Example", initials: "EX", logoUrl: second, size: "sm" }).props.children.props.src, second);
  assert.equal(mount({ companyName: "Example Two", initials: "EX", logoUrl: first, size: "sm" }).props.children.props.src, first);
  supplied.props.onError();
  assert.equal(mount({ companyName: "Example", initials: "EX", logoUrl: second }).props.children.props.width, 64);
  for (const logoUrl of [undefined, "//example.invalid/logo.png", "https://example.invalid/company-logos/ex.png",
    "/company-logos/../logo.png", "/company-logos/ex.png?redirect=1", "data:image/png;base64,eA=="]) {
    const fallback = mount({ logoUrl });
    assert.equal(fallback.props.children, "–");
    assert.match(fallback.props.className, /\bsize-16\b/);
  }
});

test("compact cards retain long metadata, meaningful eligibility and top-row actions", async () => {
  const { OpportunityCardContent, opportunityCardClasses } = await load("../src/components/jobs/opportunity-card-content.tsx", {
    "./match-requirements": { MatchChips: "MatchChips" }, "next/link": { default: "Link" },
    "react/jsx-runtime": runtime, "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }), "@/components/ui/button": { Button: "Button" },
    "./company-mark": { CompanyMark: "CompanyMark" }, "./company-avatar": { CompanyAvatar: "CompanyAvatar" },
    "./eligibility-badge": { EligibilityBadge: "EligibilityBadge" }, "./match-score": { MatchScore: "MatchScore" },
    "@/lib/job-description": await load("../src/lib/job-description.ts"),
  });
  const location = "Berlin, Frankfurt am Main, Munich, London, and Zürich";
  const job = { company: "QuantCo", initials: "QU", companyLogoUrl: "/company-logos/example.png", skills: [],
    location, eligibility: "eligible", matchScore: 84, description: "Research and engineering." };
  const action = jsx("TrackerBadge", { children: "Saved" });
  const compact = nodes(OpportunityCardContent({ job, density: "compact", action }));
  assert.deepEqual(compact.find((node) => node.type === "CompanyAvatar").props,
    { companyName: job.company, initials: "QU", logoUrl: job.companyLogoUrl, size: "sm" });
  // The company name renders through the CompanyName helper: plain text without a company page, a link with one.
  const company = compact.find((node) => typeof node.type === "function" && node.props.job === job);
  assert.equal(company.type(company.props).props.children, job.company);
  assert.equal(company.type(company.props).type, "span");
  const linked = company.type({ ...company.props, job: { ...job, companyHref: "/jobs/companies/acme" } });
  assert.deepEqual([linked.type, linked.props.href, linked.props.children], ["Link", "/jobs/companies/acme", job.company]);
  assert.match(linked.props.className, /relative z-10/, "above the card's cover button");
  assert.ok(compact.some((node) => node.props.children === location));
  assert.equal(compact.find((node) => node.type === "MatchScore").props.score, 84);
  assert.ok(compact.findIndex((node) => node.type === "TrackerBadge") < compact.findIndex((node) => node.type === "EligibilityBadge"));
  assert.match(compact.find((node) => node.props.children === job.description).props.className, /line-clamp-2/);
  assert.match(opportunityCardClasses(true, "compact"), /border-primary/);
  assert.match(opportunityCardClasses(false, "compact"), /border-line/);
  assert.doesNotMatch(opportunityCardClasses(false, "compact"), /\b(?:h-full|min-h-)\b/);
  const sparse = nodes(OpportunityCardContent({ job: { ...job, eligibility: "unknown", matchScore: null, description: undefined }, density: "compact" }));
  assert.equal(sparse.find((node) => node.type === "MatchScore").props.score, null);
  assert.ok(!sparse.some((node) => node.type === "EligibilityBadge"));
  const comfortable = nodes(OpportunityCardContent({ job }));
  assert.deepEqual(comfortable.find((node) => node.type === "CompanyAvatar")?.props,
    { companyName: job.company, initials: "QU", logoUrl: job.companyLogoUrl });
});

async function detailPage(requireCompletedAccount) {
  const { default: render } = await load("../src/app/(workspace)/opportunities/[id]/page.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/lib/auth/account": { requireCompletedAccount },
    "@/components/jobs/opportunity-detail-view": detailView, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/workspace/recommended-jobs": { StandaloneOpportunitySave: "StandaloneOpportunitySave" },
    "@/app/(workspace)/jobs/save-action": { saveOpportunity() {} },
    "@/lib/api/opportunity-assessment": assessmentApi,
    "@/lib/feature-flags": featureFlags,
    "@/lib/profile-skills": profileSkillsApi,
    "@/components/ui/error-state": { ErrorState: "Error" }, "@/lib/api/client": { ApiError }, "@/lib/jobs-url": jobsUrl,
  });
  return async (routeId = id, query = {}) => nodes(await render({
    params: Promise.resolve({ id: routeId }), searchParams: Promise.resolve(query),
  })).flatMap((node) => node.type === detailView.OpportunityDetailView ? [node, ...nodes(node.type(node.props))] : [node]);
}

test("direct detail reads the public record and authenticated assessments after the account guard", async () => {
  const calls = [];
  const page = await detailPage(async () => ({
    api: { request: async (...args) => {
      calls.push(args);
      if (args[0] === "/api/v1/applications") return { items: [] };
      if (args[0].endsWith("/match")) return { score: 0, eligibility: "not_eligible" };
      if (args[0].endsWith("/eligibility")) return { status: "unknown", reasons: [] };
      return { ...opportunity, is_active: true, skills: [] };
    } },
  }));
  const direct = await page();
  assert.equal(tab(direct, "Back to Jobs").props.href, "/jobs");
  assert.equal(direct.find((node) => node.type === "h1").props.children, opportunity.title);
  const context = { view: "saved", q: "C++", location: "Paris", degree_level: "master", study_year: "1", page: "5" };
  const refreshed = await page(id, { ...context, returnTo: "https://example.invalid/", type: "job" });
  const back = tab(refreshed, "Back to Jobs").props.href;
  assert.match(back, /^\/jobs\?/);
  assert.deepEqual(queryOf(back), context);
  const endpoint = "/api/v1/opportunities/" + id;
  assert.deepEqual(calls, Array.from({ length: 2 }, () =>
    [[endpoint, { authentication: "none" }], [endpoint + "/match"], [endpoint + "/eligibility"], ["/api/v1/applications"]]).flat());
  assert.equal(typeof direct.find((node) => node.type === "StandaloneOpportunitySave").props.saveAction, "function");
  assert.ok(direct.some((node) => node.props.children === "0/100"));
  assert.ok(direct.some((node) => node.props.children === "Eligibility unknown."));
  const denied = await detailPage(async () => { throw new Error("redirect /sign-in"); });
  await assert.rejects(() => denied(), /redirect \/sign-in/);
});

test("the footer is the only official link with Copilot on or off, including full details from Saved", async () => {
  const listingGap = { rule: "degree_level", status: "unknown", reason: "Opportunity does not specify a degree level" };
  const assessment = { match: null, eligibility: { status: "unknown", reasons: [listingGap] } };
  const official = (tree) => tree.filter((node) => node.type === "a" && node.props.href === opportunity.url);
  for (const copilotEnabled of [false, true]) {
    for (const is_active of [false, true]) {
      const tree = nodes(detailView.OpportunityDetailView({
        opportunity: { ...opportunity, is_active, skills: [] }, assessment, copilotEnabled,
      }));
      const footer = tree.find((node) => node.type === "footer");
      assert.equal(official(tree).length, 1);
      assert.equal(official(nodes(footer))[0].props.children[0], is_active ? "Apply on official site" : "View official listing");
    }
  }
  const saved = row("saved");
  const summary = nodes(detailView.OpportunityDetailView({ opportunity: saved.opportunity, assessment, detailContext: "view=saved" }));
  assert.equal(official(summary).length, 0);
  const fullDetails = tab(summary, "View full details");
  const fullUrl = new URL(fullDetails.props.href, "https://fixture.invalid");
  const page = await detailPage(async () => ({ api: { request: async (path) => {
    if (path === "/api/v1/applications") return { items: [saved] };
    if (path.endsWith("/match")) return assessment.match;
    if (path.endsWith("/eligibility")) return assessment.eligibility;
    assert.equal(path, "/api/v1" + fullUrl.pathname);
    return { ...opportunity, is_active: true, skills: [] };
  } } }));
  const full = await page(fullUrl.pathname.split("/").at(-1), Object.fromEntries(fullUrl.searchParams));
  assert.equal(official(full).length, 1);
  assert.equal(official(full)[0].props.children[0], "Apply on official site");
  assert.equal(queryOf(tab(full, "Back to Jobs").props.href).view, "saved");
});

test("detail Save appears in the header while the official link stays in the footer", () => {
  const tree = nodes(detailView.OpportunityDetailView({ opportunity, assessment: null, saveControl: jsx("SaveMarker", {}) }));
  assert.ok(nodes(tree.find((node) => node.type === "header")).some((node) => node.type === "SaveMarker"));
  assert.ok(!nodes(tree.find((node) => node.type === "footer")).some((node) => node.type === "SaveMarker"));
});

test("detail Application deadline shows the date as before, or No deadline stated in muted text (Jobs panel and /explore/[id])", () => {
  const deadlineValue = (props) => {
    const tree = nodes(detailView.OpportunityDetailView({ assessment: null, ...props }));
    assert.ok(tree.some((node) => node.props.children === "At a glance"), "the facts section is always shown");
    const fact = tree.find((node) => node.type === "div" && nodes(node).some((child) => child.type === "dt" && child.props.children === "Application deadline"));
    return nodes(fact).find((node) => node.type === "dd");
  };
  for (const standalone of [false, true]) {
    const props = standalone ? { standalone, guestActions: jsx("GuestActions", {}) } : {};
    const dated = deadlineValue({ ...props, opportunity: { ...opportunity, deadline: "2027-01-31T00:00:00" } });
    const time = nodes(dated).find((node) => node.type === "time");
    assert.deepEqual(time.props, { dateTime: "2027-01-31", children: "31/01/2027" }, "same date element as before");
    assert.ok(!nodes(dated).some((node) => node.props.children === "No deadline stated"));
    for (const deadline of [null, undefined, "not a date"]) {
      const missing = deadlineValue({ ...props, opportunity: { ...opportunity, deadline } });
      const label = nodes(missing).find((node) => node.props.children === "No deadline stated");
      assert.equal(label.props.className, "text-muted");
      assert.ok(!nodes(missing).some((node) => node.type === "time"), "no date element for a missing deadline");
      assert.ok(nodes(missing).some((node) => node.type === "Icon" && node.props.name === "calendar"), "keeps the calendar icon");
    }
  }
});

test("detail Published shows the exact date, or Hiring all year round past the threshold", () => {
  const published = (posted_at) => {
    const tree = nodes(detailView.OpportunityDetailView({ opportunity: { ...opportunity, posted_at }, assessment: null }));
    const term = tree.find((node) => node.type === "dt" && node.props.children === "Published");
    return term && { term, value: nodes(tree[tree.indexOf(term) + 1]).find((node) => node.type === "span").props.children };
  };
  const day = 86_400_000;
  const recent = published(new Date(Date.now() - 182 * day).toISOString());
  assert.match(recent.value, /^\d{2}\/\d{2}\/\d{4}$/, "recent postings keep the exact date");
  assert.equal(recent.term.props.className, "metadata-text", "the Published term stays visible next to a date");
  const old = published(new Date(Date.now() - 184 * day).toISOString());
  assert.equal(old.value, "Hiring all year round");
  assert.equal(old.term.props.className, "sr-only", "never shows 'Published Hiring all year round'");
  assert.equal(published(null), undefined, "unknown dates are omitted");
});

test("the detail overview preserves a zero match and distinguishes unavailable from loading", () => {
  const overview = (assessment) => {
    const tree = nodes(detailView.OpportunityDetailView({ opportunity: { ...opportunity, skills: [] }, assessment, standalone: true }));
    return nodes(tree.find((node) => node.props["aria-label"] === "Match overview"));
  };
  const zero = overview({ match: { score: 0, reasons: [] }, eligibility: null });
  assert.equal(zero.find((node) => node.props.className?.includes("text-4xl")).props.children[0], 0);
  const missing = overview({ match: null, eligibility: null });
  assert.ok(missing.some((node) => node.props.children === "Match score unavailable"));
  assert.ok(!missing.some((node) => node.props.className?.includes("text-4xl")));
  assert.ok(overview(null).some((node) => node.props.children === "Loading match score…"));
});

test("a failed request leaves the other Copilot evaluation available", async () => {
  const match = { score: 0, eligibility: "not_eligible" };
  const eligibility = { status: "unknown", reasons: [] };
  for (const failed of ["match", "eligibility"]) {
    const result = await assessmentApi.readOpportunityAssessment({ request: async (path) => {
      const suffix = path.split("/").at(-1);
      if (suffix === failed) throw new ApiError(503, "network_error");
      return suffix === "match" ? match : eligibility;
    } }, id);
    const tree = nodes(detailView.OpportunityDetailView({
      opportunity: { ...opportunity, skills: [] }, assessment: result, copilotEnabled: true,
    }));
    if (failed === "match") {
      assert.ok(tree.some((node) => node.props.children === "Match score could not be loaded."));
      assert.ok(tree.some((node) => node.props.children === "Eligibility unknown."));
      assert.ok(!tree.some((node) => node.props.children === "No positive match reasons were provided for this opportunity."));
    } else {
      assert.ok(tree.some((node) => node.props.children === "0/100"));
      assert.ok(tree.some((node) => node.props.children === "Eligibility could not be loaded."));
      assert.ok(tree.some((node) => node.props.children === "No positive match reasons were provided for this opportunity."));
      assert.ok(!tree.some((node) => node.props.children === "Eligibility unknown."));
    }
    assert.ok(!tree.some((node) => node.props.children === "Suggested next action"));
  }
});

test("a late catalog response never replaces the selected Saved or Applied listing", async (t) => {
  installDom(t);
  const states = [], effects = [];
  let stateIndex, effectIndex;
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: {
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useRef: (current) => ({ current }),
      useState(initial) {
        const index = stateIndex++;
        if (!(index in states)) states[index] = initial;
        return [states[index], (value) => { states[index] = value; }];
      },
      useEffect(run, deps) {
        const index = effectIndex++;
        const old = effects[index];
        if (!old || deps.some((value, i) => value !== old.deps[i])) {
          old?.cleanup?.();
          effects[index] = { deps, cleanup: run() };
        }
      },
    },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"),
    "react/jsx-runtime": runtime, "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: (job) => ({ id: job.id }), postedLabel: (value) => value === "2026-11-10T00:00:00" ? "Posted 26 days ago" : undefined },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/opportunity-details": detailUi, "@/components/jobs/opportunity-detail-view": detailView,
  });
  const second = { ...opportunity, id: "00000000-0000-4000-8000-000000000002", url: "https://example.invalid/second" };
  const third = { ...opportunity, id: "00000000-0000-4000-8000-000000000003" };
  const fourth = { ...opportunity, id: "00000000-0000-4000-8000-000000000004" };
  const items = [opportunity, second, third, fourth].map((job) =>
    ({ opportunity: row("saved", job).opportunity, status: "saved", match: null }));
  const requests = new Map();
  const loadCatalog = (jobId) => new Promise((resolve, reject) => requests.set(jobId, { resolve, reject }));
  const loadAssessment = async () => ({ match: null, eligibility: null });
  function render() {
    stateIndex = effectIndex = 0;
    return nodes(RecommendedJobs({ items, loadAssessment, loadCatalog, copilotEnabled: false }));
  }
  const select = (tree, jobId) => tree.find((node) => node.type === "JobCard" && node.props.job.id === jobId).props.onSelect();
  function details(tree) {
    const views = tree.filter((node) => node.type === detailView.OpportunityDetailView);
    assert.equal(views.length, 2);
    return views.map(({ type, props }) => nodes(type(props)));
  }
  const initial = render();
  assert.deepEqual([...requests.keys()], [], "nothing is loaded before a card is chosen");
  select(initial, id);
  const first = render();
  assert.deepEqual([...requests.keys()], [id]);
  select(first, second.id);
  const pending = render();
  assert.deepEqual([...requests.keys()], [id, second.id]);
  requests.get(second.id).resolve({ ...second, is_active: true, skills: [] });
  await Promise.resolve();
  requests.get(id).resolve({ ...opportunity, is_active: true, skills: [] });
  await Promise.resolve();
  for (const tree of details(render())) {
    assert.deepEqual(tree.filter((node) => node.type === "a").map((node) => node.props.href), [second.url]);
  }
  select(pending, third.id);
  const missing = render();
  requests.get(third.id).resolve({ ...third, url: null, is_active: true, skills: [] });
  await Promise.resolve();
  for (const tree of details(render())) {
    assert.ok(tree.some((node) => node.props.children === "No official link is available for this opportunity."));
  }
  select(missing, fourth.id);
  render();
  requests.get(fourth.id).reject(new Error("catalog unavailable"));
  await Promise.resolve();
  for (const tree of details(render())) {
    assert.ok(tab(tree, "View full details"));
    assert.ok(tree.some((node) => node.props.children === "The official listing could not be loaded. Open full details to try again."));
  }
});

test("nothing is selected on load; details open only after a card is clicked", async (t) => {
  installDom(t);
  const hooks = selectionState();
  const effects = [];
  let effectIndex;
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: {
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useRef: (current) => ({ current }),
      useState: hooks.useState,
      useEffect(run, deps) {
        const index = effectIndex++;
        const old = effects[index];
        if (!old || deps.some((value, i) => value !== old.deps[i])) {
          old?.cleanup?.();
          effects[index] = { deps, cleanup: run() };
        }
      },
    },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"),
    "react/jsx-runtime": runtime, "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: (job) => ({ id: job.id }), postedLabel: () => undefined },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/opportunity-details": detailUi, "@/components/jobs/opportunity-detail-view": detailView,
  });
  const second = { ...opportunity, id: "00000000-0000-4000-8000-000000000002" };
  const tracked = row("saved", { ...opportunity, id: "00000000-0000-4000-8000-000000000003" }).opportunity;
  let items = [{ opportunity, match: null }, { opportunity: second, match: null }, { opportunity: tracked, status: "saved", match: null }];
  const assessed = [], catalogued = [];
  const loadAssessment = async (jobId) => { assessed.push(jobId); return { match: null, eligibility: null }; };
  const loadCatalog = async (jobId) => { catalogued.push(jobId); return null; };
  const render = () => {
    hooks.reset();
    effectIndex = 0;
    return nodes(RecommendedJobs({ items, loadAssessment, loadCatalog }));
  };
  const views = (tree) => tree.filter((node) => node.type === detailView.OpportunityDetailView);
  const panel = (tree) => tree.find((node) => node.props["aria-label"] === "Selected opportunity");
  const drawer = (tree) => tree.find((node) => node.type === "Drawer");
  const layout = (tree) => tree.find((node) => node.type === "div" && node.props.children?.[0]?.props?.["aria-label"] === "Recommended opportunities");
  const placeholder = (tree) => tree.some((node) => node.props.children === "Select an opportunity to see its details");

  const initial = render();
  assert.equal(initial.filter((node) => node.type === "JobCard").length, 3, "the list still renders with no selection");
  assert.ok(initial.filter((node) => node.type === "JobCard").every((node) => !node.props.selected));
  assert.equal(views(initial).length, 0);
  assert.equal(panel(initial).props.hidden, true, "no detail panel before a card is chosen");
  assert.ok(!/xl:flex/.test(panel(initial).props.className));
  assert.equal(nodes(panel(initial)).length, 1, "the hidden panel is empty");
  assert.ok(!placeholder(initial), "no placeholder message");
  assert.match(layout(initial).props.className, /xl:grid-cols-\[minmax\(0,1fr\)_minmax\(0,0fr\)\] xl:gap-x-0/, "the list takes the full width");
  assert.equal(drawer(initial).props.open, false, "the mobile drawer stays closed");
  assert.deepEqual(assessed, []);
  assert.deepEqual(catalogued, []);

  initial.find((node) => node.type === "JobCard" && node.props.job.id === second.id).props.onSelect();
  const chosen = render();
  assert.equal(views(chosen).length, 2, "desktop panel and mobile drawer show the clicked card");
  assert.ok(views(chosen).every(({ props }) => props.opportunity.id === second.id));
  assert.equal(panel(chosen).props.hidden, false);
  assert.match(panel(chosen).props.className, /xl:flex/, "the panel appears on desktop");
  assert.match(layout(chosen).props.className, /xl:grid-cols-\[minmax\(0,0\.95fr\)_minmax\(0,1\.05fr\)\] xl:gap-x-6/, "the list narrows");
  assert.equal(views(chosen).find((view) => nodes(panel(chosen)).includes(view)).props.onClose instanceof Function, true, "the desktop panel has a Close button");
  assert.equal(drawer(chosen).props.open, true);
  assert.deepEqual(chosen.filter((node) => node.type === "JobCard" && node.props.selected).map((node) => node.props.job.id), [second.id]);
  assert.deepEqual(assessed, [second.id]);
  assert.deepEqual(catalogued, [], "listings with a URL do not need the catalog");

  chosen.find((node) => node.type === "JobCard" && node.props.job.id === tracked.id).props.onSelect();
  render();
  assert.deepEqual(catalogued, [tracked.id], "tracked summaries load the catalog only once picked");

  items = [{ opportunity, match: null }];
  const replaced = render();
  assert.equal(views(replaced).length, 0, "a selection that left the list does not fall back to the first card");
  assert.equal(panel(replaced).props.hidden, true);
  assert.ok(!placeholder(replaced));
  assert.equal(drawer(replaced).props.open, false);

  items = [];
  hooks.reset();
  effectIndex = 0;
  assert.equal(RecommendedJobs({ items, loadAssessment, loadCatalog }), null);
});

async function detailPanelHarness() {
  const hooks = selectionState();
  const effects = [];
  let effectIndex;
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: {
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useRef: (current) => ({ current }),
      useState: hooks.useState,
      useEffect(run, deps) {
        const index = effectIndex++;
        const old = effects[index];
        if (!old || deps.some((value, i) => value !== old.deps[i])) {
          old?.cleanup?.();
          effects[index] = { deps, cleanup: run() };
        }
      },
    },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"),
    "react/jsx-runtime": runtime, "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: (job) => ({ id: job.id }), postedLabel: () => undefined },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/opportunity-details": detailUi, "@/components/jobs/opportunity-detail-view": { OpportunityDetailView: "OpportunityDetailView", opportunityDisplayDate: () => undefined },
  });
  const second = { ...opportunity, id: "00000000-0000-4000-8000-000000000002" };
  const items = [{ opportunity, match: null }, { opportunity: second, match: null }];
  const focused = [];
  const loadAssessment = async () => ({ match: null, eligibility: null });
  const render = () => {
    hooks.reset();
    effectIndex = 0;
    const tree = nodes(RecommendedJobs({ items, loadAssessment, loadCatalog: async () => null }));
    const list = tree.find((node) => node.props["aria-label"] === "Recommended opportunities");
    list.props.ref.current = fakeList(items.map((item) => item.opportunity.id), focused);
    return tree;
  };
  const panel = (tree) => tree.find((node) => node.props["aria-label"] === "Selected opportunity");
  const layout = (tree) => tree.find((node) => node.type === "div" && node.props.children?.[0]?.props?.["aria-label"] === "Recommended opportunities");
  const card = (tree, jobId) => tree.find((node) => node.type === "JobCard" && node.props.job.id === jobId);
  const isOpen = (tree) => {
    const open = panel(tree).props.hidden === false;
    assert.equal(/xl:flex/.test(panel(tree).props.className), open);
    assert.equal(/xl:grid-cols-\[minmax\(0,0\.95fr\)_minmax\(0,1\.05fr\)\]/.test(layout(tree).props.className), open, "list width follows the panel");
    assert.equal(/xl:grid-cols-\[minmax\(0,1fr\)_minmax\(0,0fr\)\]/.test(layout(tree).props.className), !open);
    return open;
  };
  return { render, panel, layout, card, isOpen, focused, second };
}

test("Close, Escape and a second click close the desktop panel, restore the full width and return focus to the card", async (t) => {
  const dom = installDom(t);
  const { render, panel, layout, card, isOpen, focused, second } = await detailPanelHarness();
  assert.match(layout(render()).props.className, /motion-safe:transition-\[grid-template-columns,column-gap\] motion-safe:duration-200/, "a short width transition, only when motion is allowed");
  assert.ok(!/(?<!motion-safe:)transition|duration/.test(layout(render()).props.className.replace(/motion-safe:\S+/g, "")));
  assert.equal(dom.listeners, 0, "Escape is not handled while nothing is open");

  // Close button
  card(render(), second.id).props.onSelect();
  let tree = render();
  assert.equal(isOpen(tree), true);
  assert.equal(card(tree, second.id).props.selected, true, "the chosen card stays marked while the panel is open");
  assert.equal(dom.listeners, 1);
  const view = nodes(panel(tree)).find((node) => node.type === "OpportunityDetailView");
  view.props.onClose();
  tree = render();
  assert.equal(isOpen(tree), false, "Close restores the full-width list");
  assert.ok(tree.filter((node) => node.type === "JobCard").every((node) => !node.props.selected));
  assert.equal(tree.find((node) => node.type === "Drawer").props.open, false);
  assert.deepEqual(focused, [{ id: second.id, options: { preventScroll: true } }], "focus returns to the card that opened the panel");
  assert.equal(dom.listeners, 0, "the Escape listener is removed");

  // Escape
  card(tree, id).props.onSelect();
  tree = render();
  assert.equal(isOpen(tree), true);
  assert.equal(dom.keydown("Enter").defaultPrevented, false, "other keys are ignored");
  dom.state.dialogOpen = true;
  assert.equal(dom.keydown("Escape").defaultPrevented, false, "an open dialog handles its own Escape");
  dom.state.dialogOpen = false;
  assert.equal(dom.keydown("Escape").defaultPrevented, true);
  tree = render();
  assert.equal(isOpen(tree), false, "Escape restores the full-width list");
  assert.deepEqual(focused.at(-1), { id, options: { preventScroll: true } });

  // Second click on the selected card
  card(tree, second.id).props.onSelect();
  tree = render();
  assert.equal(isOpen(tree), true);
  card(tree, second.id).props.onSelect();
  tree = render();
  assert.equal(isOpen(tree), false, "clicking the selected card again closes the panel");
  assert.deepEqual(focused.at(-1), { id: second.id, options: { preventScroll: true } });

  // Switching cards keeps the panel open
  card(tree, id).props.onSelect();
  card(render(), second.id).props.onSelect();
  tree = render();
  assert.equal(isOpen(tree), true);
  assert.deepEqual(tree.filter((node) => node.type === "JobCard" && node.props.selected).map((node) => node.props.job.id), [second.id]);
});

test("the mobile drawer keeps its Close and clears the selection; at desktop width it hands over to the panel", async (t) => {
  const dom = installDom(t, { desktop: false });
  const { render, card, isOpen, focused, second } = await detailPanelHarness();
  card(render(), second.id).props.onSelect();
  let tree = render();
  const drawer = tree.find((node) => node.type === "Drawer");
  assert.equal(drawer.props.open, true);
  assert.equal(drawer.props.closeAt, "(min-width: 1280px)");
  assert.equal(drawer.props.title, "Opportunity details", "the Drawer renders its own Close button and handles Escape");
  assert.equal(dom.keydown("Escape").defaultPrevented, false, "the page listener leaves mobile Escape to the drawer");
  drawer.props.onClose();
  tree = render();
  assert.equal(tree.find((node) => node.type === "Drawer").props.open, false);
  assert.ok(tree.filter((node) => node.type === "JobCard").every((node) => !node.props.selected), "closing on mobile clears the selection");
  assert.equal(isOpen(tree), false);
  assert.deepEqual(focused, [], "the Drawer restores focus itself");

  dom.state.desktop = true;
  card(tree, id).props.onSelect();
  tree = render();
  tree.find((node) => node.type === "Drawer").props.onClose();
  tree = render();
  assert.equal(tree.find((node) => node.type === "Drawer").props.open, false, "the drawer closes at desktop width");
  assert.equal(isOpen(tree), true, "and the desktop panel keeps the selection");
});

test("opening and closing the panel keeps the clicked card in place on screen", async (t) => {
  installDom(t);
  const frames = [];
  const previous = { raf: globalThis.requestAnimationFrame };
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  t.after(() => { globalThis.requestAnimationFrame = previous.raf; });
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: { useSyncExternalStore: (_s, snapshot) => snapshot(), useRef: (current) => ({ current }), useState: selectionState().useState, useEffect() {} },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"),
    "react/jsx-runtime": runtime, "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: (job) => ({ id: job.id }), postedLabel: () => undefined },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/opportunity-details": detailUi, "@/components/jobs/opportunity-detail-view": { OpportunityDetailView: "OpportunityDetailView", opportunityDisplayDate: () => undefined },
  });
  const scroller = { scrollTop: 500, scrollHeight: 4000, clientHeight: 800 };
  let top = 300;
  const button = { dataset: { opportunityId: id }, isConnected: true, closest: (selector) => selector === "main" ? scroller : null, getBoundingClientRect: () => ({ top }), focus() {} };
  const tree = nodes(RecommendedJobs({ items: [{ opportunity, match: null }], loadAssessment: async () => ({ match: null, eligibility: null }) }));
  tree.find((node) => node.props["aria-label"] === "Recommended opportunities").props.ref.current = { querySelectorAll: () => [button] };
  tree.find((node) => node.type === "JobCard").props.onSelect();
  top = 340; // the list narrowed and the card moved down
  frames.shift()();
  assert.equal(scroller.scrollTop, 540, "the scroll follows the card so it stays where it was");
  assert.equal(frames.length, 1, "keeps following during the width transition");
});

test("the flag gates profile skills reads across Recommended, Saved and Applied", async (t) => {
  const env = { ...process.env };
  delete env.OPPORTUNITY_COPILOT_ENABLED;
  t.mock.property(process, "env", env);
  const savedSkills = [{ id: "python", name: "Python" }];
  const jobsFixture = await fixture((path) => {
    if (path === "/api/v1/profile/skills") return savedSkills;
    if (path === "/api/v1/applications") return { items: [row("saved"), row("applied", { ...opportunity, id: "applied-fixture" })], total: 2 };
    return { items: [{ opportunity, match: null }], total: 1, page_size: 12 };
  });
  const calls = [];
  const page = await detailPage(async () => ({ api: { request: async (path) => {
    calls.push(path);
    if (path.endsWith("/match")) return { score: 42, reasons: ["Matches 1 of 3 skills: Python"] };
    if (path.endsWith("/eligibility")) return { status: "possibly_eligible", reasons: [] };
    if (path === "/api/v1/profile/skills") return savedSkills;
    if (path === "/api/v1/applications") return { items: [] };
    return { ...opportunity, is_active: true, skills: savedSkills };
  } } }));
  for (const enabled of [false, true]) {
    if (enabled) env.OPPORTUNITY_COPILOT_ENABLED = "true";
    for (const view of ["saved", "applied"]) {
      const trackerList = list(await jobsFixture.visit({ view }));
      assert.equal(trackerList.copilotEnabled, enabled);
      assert.deepEqual(trackerList.profileSkills, enabled ? savedSkills : null);
    }
    const jobsList = list(await jobsFixture.visit());
    assert.equal(jobsList.copilotEnabled, enabled);
    assert.deepEqual(jobsList.profileSkills, enabled ? savedSkills : null);
    const tree = await page();
    assert.equal(tree.some((node) => node.props["aria-label"] === "Opportunity Copilot"), enabled);
    assert.equal(tree.some((node) => node.props["aria-label"] === "Skills matched"), enabled);
    const explanation = nodes(tree.find((node) => node.props["aria-label"] === "Your fit for this opportunity"));
    for (const label of ["Why this fits", "What to check", "Matches 1 of 3 skills: Python", "Possibly eligible"]) {
      assert.equal(explanation.filter((node) => node.props.children === label).length, 1);
    }
  }
  const endpoint = "/api/v1/opportunities/" + id;
  assert.deepEqual(calls, [endpoint, endpoint + "/match", endpoint + "/eligibility", "/api/v1/applications",
    endpoint, endpoint + "/match", endpoint + "/eligibility", "/api/v1/applications", "/api/v1/profile/skills"]);
  assert.equal(jobsFixture.calls.filter(([path]) => path === "/api/v1/profile/skills").length, 3);
});

test("Copilot suggests one grounded action and preserves the B6 verdict and checks", () => {
  const profileGap = { rule: "study_year", status: "unknown", reason: "Student study year is not known" };
  const listingGap = { rule: "degree_level", status: "unknown", reason: "Opportunity does not specify a degree level" };
  const mismatch = { rule: "location", status: "not_eligible", reason: "A confirmed mismatch for this fixture" };
  const unclear = { ...listingGap, reason: "Unknown reason from the evaluator" };
  const render = (reasons, options = {}) => nodes(detailView.OpportunityDetailView({
    opportunity: { ...opportunity, skills: [], ...options.listing },
    assessment: { match: { score: 99 }, eligibility: { status: "not_eligible", reasons } },
    copilotEnabled: options.enabled ?? true,
  }));
  const action = (tree) => tree.find((node) => Array.isArray(node.props.children)
    && node.props.children[0]?.props?.children === "Suggested next action");
  const profile = render([listingGap, profileGap, mismatch]);
  assert.equal(action(profile).props.children[1].props.href, "/profile");
  assert.ok(profile.some((node) => node.props.children === "Not eligible"));
  assert.ok(profile.some((node) => node.props.children === "Confirmed mismatch"));
  assert.ok(profile.some((node) => node.props.children === "Eligibility details"));
  const listingOnly = render([listingGap]);
  assert.equal(action(listingOnly), undefined);
  assert.equal(listingOnly.filter((node) => node.type === "a" && node.props.href === opportunity.url).length, 1);
  const closed = render([listingGap], { listing: { is_active: false } });
  assert.equal(closed.filter((node) => node.type === "a" && node.props.href === opportunity.url).length, 1);
  assert.match(closed.find((node) => node.type === "a" && node.props.href === opportunity.url).props.children[0], /View official listing/);
  assert.equal(action(render([listingGap], { listing: { url: "javascript:alert(1)" } })), undefined);
  assert.equal(action(render([unclear, mismatch])), undefined);
  const b6 = render([listingGap], { enabled: false });
  assert.equal(action(b6), undefined);
  assert.ok(b6.some((node) => node.props.children === "Check the official listing."));
});

test("Copilot compares structured skill IDs and distinguishes empty lists from unavailable data", async () => {
  const listed = [{ id: "one", name: "Python" }, { id: "two", name: "Rust" }];
  const assessment = { match: { score: 42, reasons: ["Matches 1 of 3 skills: Java"] }, eligibility: null };
  const render = (profileSkills, job = { ...opportunity, skills: listed }) =>
    nodes(detailView.OpportunityDetailView({ opportunity: job, assessment, profileSkills, copilotEnabled: true }));
  const badges = (tree, label) => nodes(tree.find((node) => node.props["aria-label"] === label))
    .filter((node) => node.type === "Badge").map((node) => node.props.children);
  const mixed = render([{ id: "one", name: "Renamed Python" }, { id: "other", name: "Rust" }]);
  assert.deepEqual(badges(mixed, "Skills matched"), ["Python"]);
  assert.deepEqual(badges(mixed, "Potential gaps"), ["Rust"]);
  assert.ok(mixed.some((node) => node.props.children === "Listed in this opportunity, not added to your profile"));
  const empty = await profileSkillsApi.readProfileSkills({ request: async () => [] });
  assert.deepEqual(badges(render(empty), "Potential gaps"), ["Python", "Rust"]);
  assert.ok(render(empty).some((node) => node.props.children === "No listed skills match those in your profile."));
  assert.ok(render(empty, { ...opportunity, skills: [] }).some((node) => node.props.children === "No additional listed skills to check."));

  const missing = await profileSkillsApi.readProfileSkills({ request: async () => { throw new Error("API offline"); } });
  assert.equal(missing, null);
  const unavailable = render(missing);
  assert.ok(unavailable.some((node) => node.props.children === "Profile skills could not be loaded."));
  assert.ok(unavailable.some((node) => node.props.children === "42/100"));
  const summary = render(empty, row("saved").opportunity);
  assert.ok(summary.some((node) => node.props.children === "View full details"));
  for (const tree of [unavailable, summary, render(empty, opportunity)]) {
    assert.ok(!tree.some((node) => node.props.children === "Potential gaps"));
  }
});

test("standalone detail preserves tracker status and withholds Save when tracker state is unavailable", async () => {
  let trackerAvailable = true;
  const page = await detailPage(async () => ({ api: { request: async (path) => {
    if (path === "/api/v1/applications") {
      if (!trackerAvailable) throw new ApiError(503, "network_error");
      return { items: [row("applied")] };
    }
    if (path.endsWith("/match") || path.endsWith("/eligibility")) return null;
    return { ...opportunity, skills: [], is_active: true };
  } } }));
  const tracked = await page();
  const save = tracked.find((node) => node.type === "StandaloneOpportunitySave");
  assert.equal(save.props.status, "applied");
  assert.equal(save.props.saveAction, undefined);
  assert.equal(tracked.find((node) => node.type === "a").props.onClick, undefined);

  trackerAvailable = false;
  const unavailable = await page();
  assert.ok(!unavailable.some((node) => node.type === "StandaloneOpportunitySave"));
  assert.ok(unavailable.some((node) => node.props.children === "Save unavailable. Reload to try again."));
  assert.ok(unavailable.some((node) => node.type === "a"));
});

test("Match Score uses the final backend value and separates fit, gaps, points and the discount note", () => {
  const positive = ["Matches 2 of 4 skills: python, sql", "Software role fits your background", "Remote-friendly"];
  const gap = "Also asks for: docker, kafka";
  const cap = "Some requirements are not stated in the posting";
  const aiUnavailable = "AI similarity unavailable; deterministic components only";
  const render = (match) => nodes(detailView.OpportunityDetailView({
    opportunity: { ...opportunity, skills: [] },
    assessment: { match, eligibility: { status: "not_eligible", reasons: [] } },
  }));
  const capped = render({
    score: 60, components: { skills: 30, field_fit: 25, interests: 20, location: 0, ai: 0 },
    reasons: [...positive, gap, cap, aiUnavailable, "Not eligible: A gate failed"],
  });
  const text = (tree, value) => tree.some((node) => node.props.children === value);
  assert.ok(text(capped, "60/100"));
  assert.ok(text(capped, "Not eligible"));
  assert.ok(text(capped, "To stand out"));
  assert.ok(capped.some((node) => node.type === "p" && [node.props.children].flat().join("") === cap + ", so the score is slightly lower."));
  assert.ok(capped.some((node) => node.type === "summary" && node.props.children === "Score breakdown"));
  assert.deepEqual(capped.filter((node) => node.type === "li").map((node) => node.props.children), [...positive, gap]);
  assert.deepEqual(capped.filter((node) => node.type === "dd" && typeof node.props.children === "string").map((node) => node.props.children),
    ["30 points", "25 points", "0 points"]); // breakdown values only (the At a glance deadline is not a score); interests no longer count toward the score
  assert.ok(!text(capped, "AI similarity"));

  // Current API: the requirement checks replace the reason lists and the breakdown.
  const requirements = [
    { key: "skills", label: "Skills", status: "partial", summary: "2 of 4 skills", matched: ["python", "sql"], missing: ["docker", "kafka"], weight: 35, earned: 17.5 },
    { key: "languages", label: "Languages", status: "missing", summary: "0 of 1 languages", matched: [], missing: ["German C1"], weight: 15, earned: 0 },
  ];
  const checked = render({ score: 35, components: { skills: 18, languages: 0, ai: 0 }, reasons: [gap], requirements });
  const list = checked.find((node) => node.type === "RequirementList");
  assert.deepEqual(list.props.requirements, requirements);
  assert.ok(text(checked, "35/100"));
  assert.ok(!text(checked, "Why this fits") && !text(checked, "Score breakdown"));
  assert.ok(checked.some((node) => node.type === "Link" && node.props.href === "/profile#profile-skills-title"));

  const sparse = render({ score: 0 });
  assert.ok(text(sparse, "0/100"));
  assert.ok(text(sparse, "No positive match reasons were provided for this opportunity."));
  assert.ok(text(sparse, "No component values were provided."));
  assert.ok(!text(sparse, "To stand out"));

  const evaluated = render({ score: 12, components: { skills: 12, ai: 0 },
    reasons: ["AI similarity: 0.00 (embeddings)"] });
  assert.ok(text(evaluated, "AI similarity"));
  assert.deepEqual(evaluated.filter((node) => node.type === "dd" && typeof node.props.children === "string").map((node) => node.props.children),
    ["12 points", "0 points"]);
  assert.ok(text(evaluated, "No positive match reasons were provided for this opportunity."));
});

test("eligibility explains reported rules and keeps confirmed mismatches distinct from unverified criteria", () => {
  const reasons = [
    { rule: "degree_level", status: "not_eligible", reason: "Opportunity requires master students; student is bachelor" },
    { rule: "study_year", status: "unknown", reason: "Opportunity does not specify accepted study years" },
    { rule: "location", status: "unknown", reason: "Opportunity does not specify a location" },
    { rule: "graduation_year", status: "unknown", reason: "Student graduation year is not known" },
    { rule: "unclassified_rule", status: "possibly_eligible", reason: "This criterion still needs confirmation" },
    { rule: "another_rule", status: "eligible", reason: "Requirement met" },
  ];
  const render = (eligibility) => nodes(detailView.OpportunityDetailView({
    opportunity: { ...opportunity, skills: [] }, assessment: { match: { score: 80 }, eligibility },
  }));
  const has = (tree, text) => tree.some((node) => node.props.children === text);
  const outcome = render({ status: "not_eligible", reasons });
  assert.ok(has(outcome, "80/100"));
  assert.ok(has(outcome, "Not eligible"));
  assert.ok(has(outcome, "What to check"));
  assert.ok(has(outcome, "Confirmed mismatch"));
  assert.ok(has(outcome, "Unverified"));
  assert.ok(has(outcome, "Needs confirmation"));
  assert.ok(has(outcome, "Meets requirement"));
  assert.ok(reasons.every(({ reason }) => has(outcome, reason)));
  assert.deepEqual(outcome.filter((node) => node.type === "strong").map((node) => node.props.children),
    ["degree level", "study year, location", "graduation year", "unclassified rule"]);
  assert.deepEqual(outcome.filter((node) => node.type === "span" && node.props.className === "block").map((node) => node.props.children),
    [reasons[0].reason, "Check the official listing.", "Add your expected graduation year to your profile."]);
  assert.ok(outcome.findIndex((node) => node.props.children === "What to check")
    < outcome.findIndex((node) => node.type === "summary" && node.props.children === "Eligibility details"));

  const possible = render({ status: "possibly_eligible", reasons: [reasons.find(({ rule }) => rule === "unclassified_rule")] });
  assert.ok(has(possible, "Possibly eligible"));
  assert.ok(!has(possible, "Not eligible"));
  const unknown = render({ status: "unknown" });
  assert.ok(has(unknown, "Eligibility unknown."));
  assert.ok(has(unknown, "No per-rule eligibility details are available."));
  const unavailable = render(null);
  assert.ok(has(unavailable, "Eligibility could not be loaded."));
  assert.ok(!has(unavailable, "Eligibility unknown."));
  assert.ok(!has(unavailable, "What to check"));
});

test("switching cards scopes both Copilot surfaces and ignores the earlier in-flight assessment", async () => {
  const state = [];
  let cursor = 0;
  let cleanup;
  let effectDeps;
  let nextEffect;
  const { RecommendedJobs } = await load("../src/components/workspace/recommended-jobs.tsx", {
    react: {
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useRef: (current) => ({ current }),
      useState(initial) {
        const slot = cursor++;
        if (!(slot in state)) state[slot] = initial;
        return [state[slot], (value) => { state[slot] = value; }];
      },
      useEffect(effect, deps) {
        if (deps.some((value, index) => value !== effectDeps?.[index])) {
          effectDeps = deps;
          nextEffect = effect;
        }
      },
    },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"), "react/jsx-runtime": runtime, "@/lib/opportunities": { NO_DEADLINE_LABEL: "No deadline stated", opportunitySummary: (job) => ({ id: job.id }), postedLabel: (value) => value === "2026-11-10T00:00:00" ? "Posted 26 days ago" : undefined },
    "@/components/applications/application-controls": { ApplicationControls: "ApplicationControls" },
    "@/components/jobs/job-card": { JobCard: "JobCard" }, "@/components/ui/badge": { Badge: "Badge" },
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }),
    "@/components/jobs/opportunity-details": detailUi, "@/components/jobs/opportunity-detail-view": detailView,
  });
  const second = { ...opportunity, id: "00000000-0000-4000-8000-000000000002", title: "Second role" };
  const detailContext = "view=recommended&q=python&location=Berlin&page=2";
  const requests = new Map();
  const loadAssessment = (jobId) => new Promise((resolve) => requests.set(jobId, resolve));
  const items = [opportunity, second].map((job, index) => ({
    opportunity: { ...job, skills: [{ id: String(index), name: index ? "Second skill" : "First skill" }] }, match: null,
  }));
  const profileSkills = [];
  const applications = [{ ...row("interview", second), notes: "Existing notes", updated_at: "2026-11-20" }];
  function render() {
    cursor = 0;
    const tree = nodes(RecommendedJobs({ items, applications, detailContext, loadAssessment, copilotEnabled: true, profileSkills }));
    if (nextEffect) {
      cleanup?.();
      cleanup = nextEffect();
      nextEffect = undefined;
    }
    return tree;
  }
  render().find((node) => node.type === "JobCard" && node.props.job.id === id).props.onSelect();
  const first = render();
  first.find((node) => node.type === "JobCard" && node.props.job.id === second.id).props.onSelect();
  const pending = render().filter((node) => node.type === detailView.OpportunityDetailView);
  assert.equal(pending.length, 2);
  assert.ok(pending.every(({ props }) => props.tracking.application === applications[0]));
  assert.ok(pending.every(({ props }) => props.opportunity.id === second.id && props.assessment === null && props.detailContext === detailContext));
  assert.ok(pending.every(({ props }) => props.copilotEnabled));
  for (const { props } of pending) {
    const rendered = nodes(detailView.OpportunityDetailView(props));
    const controls = rendered.find((node) => node.type === "ApplicationControls");
    assert.equal(controls.props.opportunityId, second.id);
    assert.equal(controls.props.inline, true);
    const gaps = nodes(rendered.find((node) => node.props["aria-label"] === "Potential gaps"));
    assert.deepEqual(gaps.filter((node) => node.type === "Badge").map((node) => node.props.children), ["Second skill"]);
    assert.equal(props.profileSkills, profileSkills);
  }
  const active = { match: { score: 0 }, eligibility: { status: "unknown" } };
  requests.get(second.id)(active);
  await Promise.resolve();
  requests.get(id)({ match: { score: 87 }, eligibility: { status: "eligible" } });
  await Promise.resolve();
  const current = render().filter((node) => node.type === detailView.OpportunityDetailView);
  assert.equal(current.length, 2);
  assert.equal(requests.size, 2);
  for (const { props } of current) {
    assert.equal(props.opportunity.id, second.id);
    assert.equal(props.assessment, active);
    const content = nodes(detailView.OpportunityDetailView(props));
    assert.ok(content.some((node) => node.props.children === "0/100"));
    assert.ok(!content.some((node) => node.props.children === "87/100"));
  }
});

test("detail distinguishes malformed, 404, and 422 from service errors and preserves retry context", async () => {
  let requests = 0;
  let failure;
  const page = await detailPage(async () => ({ api: { request: async () => {
    requests += 1;
    if (failure) throw failure;
    return { ...opportunity, is_active: true, skills: [] };
  } } }));
  const missing = (tree) => tree.some((node) => node.props.children === "Opportunity not found");
  assert.ok(missing(await page("not-a-uuid")));
  assert.equal(requests, 0);
  for (const status of [404, 422]) {
    failure = new ApiError(status, "api_error");
    assert.ok(missing(await page()));
  }
  const context = { view: "applied", q: "robotics", page: "2" };
  for (const error of [new ApiError(503, "network_error"), new ApiError(401, "api_error"), new Error("failure")]) {
    failure = error;
    const tree = await page(id, context);
    assert.equal(missing(tree), false);
    const retry = tree.find((node) => node.type === "Error").props.action;
    assert.equal(retry.props.action, "/opportunities/" + id);
    assert.deepEqual(Object.fromEntries(nodes(retry).filter((node) => node.type === "input").map(({ props }) =>
      [props.name, props.value])), context);
  }
  failure = null;
  assert.ok((await page(id, context)).some((node) => node.type === "article"));
});

test("the detail segment has accessible loading and missing-ID states", async () => {
  const { default: loading } = await load("../src/app/(workspace)/opportunities/[id]/loading.tsx", { "react/jsx-runtime": runtime });
  assert.equal(loading().props.role, "status");
  assert.equal(String(loading().props["aria-busy"]), "true");
  const { default: missing } = await load("../src/app/(workspace)/opportunities/page.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link" },
    "@/lib/auth/account": { requireCompletedAccount: async () => ({}) },
  });
  const tree = nodes(await missing());
  assert.ok(tree.some((node) => node.props.children === "Opportunity not found"));
  assert.equal(tab(tree, "Back to Jobs").props.href, "/jobs");
});

test("a withdrawn detail leaves existing Saved and Applied tracker records visible", async () => {
  const entry = { ...opportunity, title: "Withdrawn internship" };
  const detail = await detailPage(async () => ({ api: { request: async () => { throw new ApiError(404, "api_error"); } } }));
  for (const [view, status] of [["saved", "saved"], ["applied", "offer"]]) {
    const tracker = row(status, entry);
    const jobs = await fixture((path, init) => {
      assert.equal(path, "/api/v1/applications");
      assert.equal(init, undefined);
      return { items: [tracker] };
    });
    const initial = await jobs.visit({ view, q: "python", page: "2" });
    const context = queryOf("/?" + list(initial).detailContext);
    const missing = await detail(entry.id, context);
    assert.ok(missing.some((node) => node.props.children === "Opportunity not found"));
    const returned = await jobs.visit(queryOf(tab(missing, "Back to Jobs").props.href));
    const item = list(returned).items[0];
    assert.equal(item.opportunity.title, entry.title);
    assert.equal(item.status, status);
  }
});

test("inactive is authoritative and deadline dates do not imply expiry or a timezone cutoff", async () => {
  let job = { ...opportunity, is_active: false, deadline: "2024-01-10T00:00:00+14:00",
    description: "Source overview", skills: [{ id: "skill", name: "Python" }], degree_level: "master", study_year: [1] };
  const page = await detailPage(async () => ({ api: { request: async () => job } }));
  const tree = await page();
  assert.ok(tree.some((node) => node.props.children === "Closed on InternCalling"));
  assert.equal(tree.find((node) => node.type === "time").props.dateTime, "2024-01-10");
  const source = tree.find((node) => node.type === "a");
  assert.equal(source.props.children[0], "View official listing");
  assert.equal(source.props.rel, "noopener noreferrer");
  assert.equal(source.props.onClick, undefined);
  assert.ok(!tree.some((node) => node.type === "StandaloneOpportunitySave"));
  for (const word of ["Source overview", "Python", "Master’s", "1"]) {
    assert.ok(tree.some((node) => node.props.children === word));
  }
  job = { ...job, is_active: true };
  const active = await page();
  assert.ok(!active.some((node) => node.props.children === "Closed on InternCalling"));
  assert.equal(active.find((node) => node.type === "a").props.children[0], "Apply on official site");
  job = { ...job, deadline: null };
  assert.ok(!(await page()).some((node) => node.type === "time"));
  for (const url of ["javascript:alert(0)", "https://user:pass@example.invalid", "//example.invalid", null]) {
    job = { ...job, url };
    assert.ok(!(await page()).some((node) => node.type === "a"));
  }
});

test("Filters has a Country select from /opportunities/counts; the chip shows the flag; old location links still work and are kept", async () => {
  const app = await fixture((path) => path.endsWith("/applications") ? { items: [] } : path.includes("saved-searches") ? { items: [] } : { items: [], page_size: 12, total: 0 });
  globalThis.__countsCalls = 0;
  globalThis.__catalogCounts = { types: { internship: 90 }, countries: { NL: 30, DE: 51, AT: 0, GB: 9 }, remote: 3 };
  const page = await app.visit({ country: "de", q: "python" });
  const search = page.find((node) => node.type === "JobsSearch").props;
  assert.equal(globalThis.__countsCalls, 1, "one public counts read");
  assert.deepEqual(search.countries, [{ code: "DE", total: 51, name: "Germany" }, { code: "NL", total: 30, name: "Netherlands" }, { code: "GB", total: 9, name: "United Kingdom" }],
    "English names A–Z, with their postings; countries without any are left out");
  assert.equal(search.applied.country, "DE", "the code is read case-insensitively");
  assert.equal(queryOf(app.calls.find(([path]) => path.includes("recommended?"))[0]).country, "DE", "country=<ISO code> reaches the API");
  assert.equal(page.find((node) => node.type === "SavedSearches").props.savable, false, "a country cannot be saved with a search yet");
  const legacy = await app.visit({ location: "Berlin" });
  assert.equal(queryOf(app.calls.filter(([path]) => path.includes("recommended?")).at(-1)[0]).location, "Berlin", "older links keep filtering");
  assert.equal(legacy.find((node) => node.type === "JobsSearch").props.applied.location, "Berlin", "and the Filters keep it");
  assert.equal(legacy.find((node) => node.type === "SavedSearches").props.savable, true);
  const elsewhere = await app.visit({ view: "saved" });
  assert.ok(!elsewhere.some((node) => node.type === "JobsSearch"));
  assert.equal(globalThis.__countsCalls, 2, "Saved and Applied do not read the counts");
  delete globalThis.__catalogCounts;

  const none = { country: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "", include_ineligible: "" };
  const box = await searchFixture({ search: "python", sort: "deadline", applied: { ...none, country: "DE" }, countries: search.countries });
  const chip = box.render().find((node) => node.props["aria-label"] === "Remove country filter: Germany");
  assert.equal(nodes(chip).find((node) => node.type === "Flag").props.code, "DE", "the chip shows the country's flag");
  assert.ok(nodes(chip).some((node) => node.props.children === "Germany"));
  assert.ok(nodes(chip).some((node) => node.props.children === "×" && node.props["aria-hidden"] === "true"));
  box.render().find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  const drawer = () => box.render().find((node) => node.type === "Drawer").props;
  const country = nodes(drawer().children).find((node) => node.type === "Select" && node.props.label === "Country");
  assert.equal(nodes(drawer().children).find((node) => node.type === "Select").props.label, "Country", "the first field, where Location was");
  assert.equal(country.props.value, "DE");
  const options = nodes(country).filter((node) => node.type === "option");
  assert.deepEqual(options.map((node) => [node.props.value, [node.props.children].flat().join("")]), [["", "Any country"], ["DE", "Germany (51)"], ["NL", "Netherlands (30)"], ["GB", "United Kingdom (9)"]]);
  assert.ok(!nodes(country).some((node) => node.type === "Flag" || node.type === "img"), "no images inside the select");
  assert.ok(!box.render().some((node) => node.props.role === "combobox" && node.props.id !== box.input().id), "no location combobox");
  country.props.onChange(change("NL"));
  drawer().children.props.onSubmit(submit);
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "python", country: "NL", sort: "deadline" });
  chip.props.onClick();
  assert.deepEqual(queryOf(box.history.at(-1)), { q: "python", sort: "deadline" }, "× removes only the country");
});

/** Regression (PR #247 review): an older `location=` survives every refinement of a restored search. */
async function legacyLocation(query) {
  const app = await fixture((path) => path.endsWith("/applications") ? { items: [] } : path.includes("saved-searches") ? { items: [] } : { items: [], page_size: 12, total: 0 });
  const request = () => queryOf(app.calls.filter(([path]) => path.includes("recommended?")).at(-1)[0]);
  const page = await app.visit(query);
  const props = page.find((node) => node.type === "JobsSearch").props;
  const box = await searchFixture({ ...props, countries: [{ code: "DE", total: 51, name: "Germany" }] });
  const drawer = () => box.render().find((node) => node.type === "Drawer").props.children;
  const chip = (label) => box.render().find((node) => node.props["aria-label"] === label);
  /** Follows the URL the component pushed, as the router would, and returns the next page and API request. */
  const follow = async () => { const next = await app.visit(queryOf(box.history.at(-1))); return { url: queryOf(box.history.at(-1)), request: request(), page: next }; };
  return { app, page, props, box, drawer, chip, follow, request };
}

test("regression: a restored location=Berlin is kept when the keyword changes", async () => {
  const { props, box, follow, request } = await legacyLocation({ q: "python", location: "Berlin" });
  assert.equal(request().location, "Berlin", "the first request already filters");
  assert.equal(props.applied.location, "Berlin");
  box.input().onChange(change("data"));
  box.render().find((node) => node.type === "form" && node.props.action === "/jobs").props.onSubmit(submit);
  const next = await follow();
  assert.deepEqual(next.url, { q: "data", location: "Berlin" }, "the next URL keeps the location");
  assert.equal(next.request.location, "Berlin", "and so does the next API request");
  assert.equal(next.request.search, "data");
  // A suggestion click navigates the same way.
  const again = await legacyLocation({ q: "python", location: "Berlin" });
  again.box.input().onChange(change("cyber"));
  again.box.render().find((node) => node.props.role === "option").props.onClick();
  assert.equal(queryOf(again.box.history.at(-1)).location, "Berlin");
});

test("regression: applying another drawer filter, or changing the country, keeps the restored location", async () => {
  const { box, drawer, follow } = await legacyLocation({ q: "python", location: "Berlin", sort: "recent" });
  box.render().find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  nodes(drawer()).find((node) => node.type === "input" && node.props.name === "work_model" && node.props.value === "remote").props.onChange();
  drawer().props.onSubmit(submit);
  const next = await follow();
  assert.deepEqual(next.url, { q: "python", location: "Berlin", work_model: "remote", sort: "recent" });
  assert.equal(next.request.location, "Berlin");
  assert.equal(next.request.work_model, "remote");
  // The sort selector and the list links are built on the server from the same state.
  assert.equal(new URLSearchParams(next.page.find((node) => node.type === "SortSelect").props.params).get("location"), "Berlin");
  assert.equal(queryOf(tab(next.page, "Saved").props.href).location, "Berlin");

  const country = await legacyLocation({ q: "python", location: "Berlin" });
  country.box.render().find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  nodes(country.drawer()).find((node) => node.type === "Select" && node.props.label === "Country").props.onChange(change("DE"));
  country.drawer().props.onSubmit(submit);
  const both = await country.follow();
  assert.deepEqual(both.url, { q: "python", country: "DE", location: "Berlin" }, "country plus location keeps both");
  assert.equal(both.request.country, "DE");
  assert.equal(both.request.location, "Berlin");
  assert.equal(both.page.find((node) => node.type === "JobsSearch").props.applied.location, "Berlin");
  assert.equal(both.page.find((node) => node.type === "SavedSearches").props.savable, false, "Save this search stays hidden while a country is applied");
  assert.equal(both.page.find((node) => node.type === "SavedSearches").props.current.location, "Berlin");
});

test("regression: the location is a counted, removable chip; removing it keeps q, the sort and the other filters", async () => {
  const { box, chip, follow } = await legacyLocation({ q: "python", location: "Berlin", country: "DE", work_model: "remote", sort: "deadline" });
  const trigger = box.render().find((node) => node.props["aria-haspopup"] === "dialog");
  assert.ok(trigger.props.children.flat().includes(" (3)"), "country, location and work model are counted");
  const location = chip("Remove location Berlin");
  assert.equal(location.type, "Button");
  assert.equal(location.props.variant, "secondary", "the same style as the other chips");
  assert.equal(chip("Remove filter: Remote").props.variant, "secondary");
  const words = (tree) => [tree.props.children].flat(Infinity).map((part) => typeof part === "string" ? part : part?.props ? words(part) : "").join("");
  assert.equal(words(location), "Location: Berlin×");
  assert.ok(nodes(location).some((node) => node.props.children === "×" && node.props["aria-hidden"] === "true"));
  location.props.onClick();
  const next = await follow();
  assert.deepEqual(next.url, { q: "python", country: "DE", work_model: "remote", sort: "deadline" });
  assert.equal(next.request.location, undefined, "removed only on purpose");
  assert.equal(next.page.find((node) => node.type === "JobsSearch").props.applied.location, "");
  // Clear filters drops it with the rest; the keyword and the sort stay.
  const cleared = await legacyLocation({ q: "python", location: "Berlin", work_model: "remote", sort: "deadline" });
  cleared.box.render().find((node) => node.type === "Button" && node.props.variant === "ghost" && node.props.children === "Clear filters").props.onClick();
  assert.deepEqual(queryOf(cleared.box.history.at(-1)), { q: "python", sort: "deadline" });
  // No location: no chip and nothing counted.
  const plain = await legacyLocation({ q: "python" });
  assert.equal(plain.box.render().find((node) => /^Remove location/.test(node.props["aria-label"] ?? "")), undefined);
  assert.ok(!plain.box.render().find((node) => node.props["aria-haspopup"] === "dialog").props.children.flat().some((part) => /\(\d+\)/.test(String(part))));
});

test("regression: the location is trimmed, capped at 255 characters, shown as text and never offered as an input", async () => {
  const markup = "<img src=x onerror=alert(1)>";
  const long = "  " + markup + "x".repeat(400) + "  ";
  const { props, box, chip, request } = await legacyLocation({ q: "python", location: long });
  const expected = long.slice(0, 255).trim();
  assert.equal(props.applied.location, expected);
  assert.equal(request().location, expected);
  const location = chip("Remove location " + expected);
  assert.ok(nodes(location).every((node) => !("dangerouslySetInnerHTML" in node.props)), "plain text children, escaped by React");
  assert.ok(nodes(location).some((node) => node.type === "span" && [node.props.children].flat().includes(expected)));
  box.render().find((node) => node.props["aria-haspopup"] === "dialog").props.onClick();
  const fields = nodes(box.render().find((node) => node.type === "Drawer").props.children);
  assert.ok(!fields.some((node) => /location/i.test(String(node.props.label ?? "")) || node.props.name === "location"), "no free-text location input");
  const blank = await legacyLocation({ q: "python", location: "   " });
  assert.equal(blank.props.applied.location, "");
  assert.equal(blank.request().location, undefined);
  const source = await readFile(new URL("../src/components/jobs/jobs-search.tsx", import.meta.url), "utf8");
  assert.ok(!source.includes("dangerouslySetInnerHTML"));
});

test("regression: saving a search while a restored location is active stores the location, and it round-trips", async () => {
  const { page } = await legacyLocation({ q: "python", location: "Berlin", degree_level: "master", study_year: "2" });
  const saved = page.find((node) => node.type === "SavedSearches").props;
  assert.equal(saved.savable, true);
  assert.deepEqual(saved.current, { search: "python", location: "Berlin", degree: "master", year: "2" });
  const client = await load("../src/lib/api/client.ts");
  const lib = await load("../src/lib/saved-searches.ts", { "./api/client": client });
  const { SavedSearches } = await load("../src/components/jobs/saved-searches.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/components/ui/icon": { Icon: "Icon" }, "@/lib/saved-searches": lib,
  });
  const hidden = nodes(SavedSearches(saved)).filter((node) => node.type === "input" && node.props.type === "hidden");
  const form = new FormData();
  for (const { props } of hidden) form.set(props.name, props.value);
  assert.equal(form.get("location"), "Berlin");
  const calls = [];
  await lib.changeSavedSearch({ request: async (path, init) => { calls.push({ path, ...init }); } }, form);
  assert.deepEqual(calls, [{ path: "/api/v1/saved-searches", method: "POST",
    body: { name: "python · Berlin · Master's · Year 2", search: "python", location: "Berlin", degree_level: "master", study_year: 2 } }]);
  const reopened = queryOf(lib.searchHref({ id, name: "x", search: "python", location: "Berlin", degree_level: "master", study_year: 2, alert: false }));
  const back = await legacyLocation(reopened);
  assert.equal(back.request().location, "Berlin");
  assert.deepEqual(back.page.find((node) => node.type === "SavedSearches").props.current, saved.current, "the old saved search round-trips unchanged");
});
