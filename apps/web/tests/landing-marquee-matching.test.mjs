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

const companyLogo = await load("../src/lib/company-logo.ts");
const organizationLogo = await load("../src/lib/organization-logo.ts", { "./company-logo": companyLogo });
const companySlugModule = await load("../src/lib/company-slug.ts");
const companies = await load("../src/lib/landing-companies.ts", { "./company-logo": companyLogo, "./organization-logo": organizationLogo, "./company-slug": companySlugModule });
const demo = await load("../src/lib/match-demo.ts");

test("the band lists unique companies in first-seen order with card-style logos and initials", () => {
  const list = companies.uniqueCompanies([
    { organization: "Sierra", company_domain: "sierra.ai", source: "x" },
    { organization: "  sierra ", company_domain: null, source: null },
    { organization: null, company_domain: "nobody.example", source: null },
    { organization: "   ", company_domain: null, source: null },
    { organization: "Quantum   Systems", company_domain: null, source: null },
    { organization: "Akur8", company_domain: null, source: null },
    { organization: "Microsoft", company_domain: null, source: null },
  ]);
  assert.deepEqual(list.map(({ name }) => name), ["Sierra", "Quantum Systems", "Akur8", "Microsoft"], "case/space duplicates and missing names are dropped");
  assert.equal(list[0].logoUrl, "/company-logos/sierra.ai.png", "API domain wins, as on the cards");
  assert.equal(list[3].logoUrl, organizationLogo.organizationLogo("Microsoft"), "falls back to the organization logo");
  assert.ok(list[3].logoUrl, "a known organization has a logo");
  assert.equal(list[2].logoUrl, organizationLogo.organizationLogo("Akur8"));
  assert.deepEqual(list.map(({ initials }) => initials), ["SI", "QU", "AK", "MI"], "initials as on the cards");
  const many = Array.from({ length: 40 }, (_, index) => ({ organization: "Company " + index, company_domain: null, source: null }));
  assert.equal(companies.uniqueCompanies(many).length, companies.MARQUEE_MAX_COMPANIES);
  assert.deepEqual(companies.uniqueCompanies([]), []);
});

async function marqueeHarness({ reduced = false } = {}) {
  const slots = [];
  let cursor = 0;
  const react = { useState(initial) { const slot = cursor++; if (!(slot in slots)) slots[slot] = initial; return [slots[slot], (next) => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }]; } };
  const { CompanyMarquee } = await load("../src/components/landing/company-marquee.tsx", {
    react, "react/jsx-runtime": runtime, "next/link": { default: "Link", __esModule: true }, "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" }, "./use-reduced-motion": { usePrefersReducedMotion: () => reduced },
  });
  return (companies) => { cursor = 0; return nodes(CompanyMarquee({ companies })); };
}
const bandList = [{ name: "Sierra", initials: "SI", logoUrl: "/company-logos/sierra.ai.png" }, { name: "Akur8", initials: "AK", logoUrl: null }];
const track = (tree) => tree.find((node) => String(node.props.className).includes("animate-marquee"));

test("the band is full width, renders the list twice, hides the copy, and moves only with motion allowed", async () => {
  const render = await marqueeHarness();
  assert.deepEqual(render([]), []);
  const tree = render(bandList);
  assert.match(tree[0].props.className, /(^| )full-bleed( |$)/, "spans the full width of the public grid");
  assert.equal(text(tree.find((node) => node.type === "h2")), "Internships this week from companies across Europe");
  const copies = tree.filter((node) => typeof node.type === "function").map((node) => nodes(node.type(node.props)));
  assert.equal(copies.length, 2);
  assert.equal(copies[0][0].props["aria-hidden"], undefined, "the first copy stays readable");
  assert.equal(copies[1][0].props["aria-hidden"], true, "the duplicate is hidden from assistive technology");
  for (const copy of copies) {
    assert.deepEqual(copy.filter((node) => node.type === "CompanyAvatar").map(({ props }) => [props.companyName, props.initials, props.logoUrl, props.size]),
      [["Sierra", "SI", "/company-logos/sierra.ai.png", "xs"], ["Akur8", "AK", null, "xs"]]);
  }
  assert.ok(!tree.some((node) => node.props.tabIndex !== undefined), "the scrolling area is not a tab stop");
  assert.ok(tree.some((node) => /mask-image:linear-gradient/.test(node.props.className ?? "")));
  assert.match(track(tree).props.className, /(^| )motion-safe:animate-marquee( |$)/, "no animation with reduced motion");
  assert.match(track(tree).props.className, /group-hover:\[animation-play-state:paused\]/, "hover still pauses it");
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /@keyframes marquee \{\s*from \{ transform: translateX\(0\); \}\s*to \{ transform: translateX\(-50%\); \}/);
});

test("Pause band keeps the band still until Play band resumes it", async () => {
  const render = await marqueeHarness();
  let tree = render(bandList);
  let button = tree.find((node) => node.type === "Button");
  assert.equal(button.props.variant, "ghost");
  assert.equal(button.props["aria-pressed"], undefined, "the label states the action");
  assert.equal(text(button), "Pause band");
  assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "pause");
  assert.match(tree.find((node) => node.type === "h2").props.className, /sm:col-start-2/, "the text keeps the centre of the row");
  assert.ok(!/ \[animation-play-state:paused\]/.test(track(tree).props.className));
  button.props.onClick();
  tree = render(bandList);
  button = tree.find((node) => node.type === "Button");
  assert.equal(text(button), "Play band");
  assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "play");
  assert.match(track(tree).props.className, / \[animation-play-state:paused\]/, "paused regardless of hover");
  button.props.onClick();
  tree = render(bandList);
  assert.equal(text(tree.find((node) => node.type === "Button")), "Pause band");
  assert.ok(!/ \[animation-play-state:paused\]/.test(track(tree).props.className));
});

test("reduced motion hides the band button", async () => {
  const render = await marqueeHarness({ reduced: true });
  const tree = render(bandList);
  assert.ok(!tree.some((node) => node.type === "Button"));
  assert.ok(tree.some((node) => node.type === "h2"));
});

test("the demo cycle reveals one requirement per step, holds the result, then moves to the next example", () => {
  let state = demo.DEMO_START;
  const seen = [[state.example, state.step, state.delay]];
  for (let i = 0; i < 7; i++) { state = demo.nextDemo(state); seen.push([state.example, state.step, state.delay]); }
  assert.deepEqual(seen, [[0, 0, 900], [0, 1, 700], [0, 2, 700], [0, 3, 700], [0, 4, 700], [0, 5, 2600], [1, 0, 500], [1, 1, 700]]);
  assert.deepEqual(demo.nextDemo({ example: 2, step: 5, delay: 2600 }), { example: 0, step: 0, delay: 500 }, "loops forever");
});

test("demo frames score only revealed met requirements and end with the verdict", () => {
  const steps = [0, 1, 2, 3, 4, 5].map((step) => demo.demoFrame(0, step));
  assert.deepEqual(steps.map(({ score }) => score), [0, 30, 50, 75, 75, 75]);
  assert.deepEqual(steps.map(({ requirements }) => requirements.filter(({ visible }) => visible).length), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual(steps.map(({ verdict }) => verdict), ["Checking requirements…", "Checking requirements…", "Checking requirements…", "Checking requirements…", "You're eligible", "You're eligible"]);
  assert.equal(steps[0].summary, "Comparing this posting with the sample profile");
  assert.equal(steps[4].summary, "3 of 4 requirements met · 75 / 100 pts");
  assert.deepEqual(steps[4].requirements.map(({ pointsLabel }) => pointsLabel), ["30 / 30 pts", "20 / 20 pts", "25 / 25 pts", "0 / 25 pts"]);
  assert.equal(demo.demoFrame(1, 5).score, 80);
  const ml = demo.demoFrame(2, 5);
  assert.equal(ml.score, 70);
  assert.equal(ml.verdict, "Not eligible · requires a Master's student");
  assert.equal(ml.summary, "3 of 4 requirements met · 70 / 100 pts");
  assert.equal(demo.DEMO_EXAMPLES.length, 3);
});

async function demoHarness({ reduced = false } = {}) {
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
  };
  const { MatchDemo } = await load("../src/components/landing/match-demo.tsx", {
    react, "react/jsx-runtime": runtime, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
    "@/components/jobs/match-requirements": { chipTone: { met: "tone-met", partial: "tone-partial", missing: "tone-missing" } },
    "@/lib/match-demo": demo, "./use-reduced-motion": { usePrefersReducedMotion: () => reduced },
  });
  return () => { cursor = 0; effectCursor = 0; return nodes(MatchDemo()); };
}

function withTimers(run) {
  const timers = [];
  const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  globalThis.setTimeout = (callback, ms) => { timers.push({ callback, ms, cleared: false }); return timers.length - 1; };
  globalThis.clearTimeout = (id) => { if (timers[id]) timers[id].cleared = true; };
  const pending = () => timers.filter((timer) => !timer.cleared && !timer.fired);
  const fire = () => { const [timer] = pending(); timer.fired = true; timer.callback(); return timer.ms; };
  return Promise.resolve(run({ pending, fire })).finally(() => { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; });
}

test("the demo card steps through an example, labels it and never uses a live region", () => withTimers(async ({ pending, fire }) => {
  const render = await demoHarness();
  let tree = render();
  assert.equal(text(tree.find((node) => node.type === "span" && text(node) === "Example")), "Example");
  assert.equal(text(tree.find((node) => node.type === "h3")), "Software Engineering Intern");
  assert.ok(!tree.some((node) => node.props["aria-live"] || node.props.role === "status" || node.props.role === "alert"), "steps are not announced");
  assert.equal(tree.find((node) => node.props.role === "img").props["aria-label"], "Match score 0 percent");
  const delays = [];
  for (let i = 0; i < 4; i++) { delays.push(fire()); tree = render(); }
  assert.deepEqual(delays, [900, 700, 700, 700]);
  assert.equal(tree.find((node) => node.props.role === "img").props["aria-label"], "Match score 75 percent");
  const ring = tree.filter((node) => node.type === "circle")[1];
  assert.equal(ring.props.strokeDasharray, "75 100");
  assert.ok(tree.some((node) => text(node) === "You're eligible"));
  const rows = tree.filter((node) => node.type === "li");
  assert.deepEqual(rows.map((row) => row.props.className.includes("tone-met") ? "met" : "missing"), ["met", "met", "met", "missing"]);
  assert.deepEqual(rows.map((row) => text(row)), ["Met: Python30 / 30 pts", "Met: SQL20 / 20 pts", "Met: Bachelor's or Master's student25 / 25 pts", "Not met: German, B2 or higher0 / 25 pts"]);
  assert.deepEqual(rows.map((row) => nodes(row).find((node) => node.type === "Icon").props.name), ["check", "check", "check", "x"],
    "met and not met differ by icon and text, not only by colour (as in match-requirements)");
  fire(); tree = render();
  assert.equal(fire(), 2600, "the finished result stays up longer");
  tree = render();
  assert.equal(text(tree.find((node) => node.type === "h3")), "Data Analyst Intern", "then the next example starts");
  assert.equal(pending().length, 1);
}));

test("Pause demo stops the cycle until Play demo resumes it", () => withTimers(async ({ pending, fire }) => {
  const render = await demoHarness();
  let tree = render();
  fire(); tree = render();
  let button = tree.find((node) => node.type === "Button");
  assert.equal(button.props.variant, "ghost");
  assert.equal(button.props["aria-pressed"], undefined, "the label states the action");
  assert.equal(text(button), "Pause demo");
  assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "pause");
  button.props.onClick();
  tree = render();
  button = tree.find((node) => node.type === "Button");
  assert.equal(text(button), "Play demo");
  assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "play");
  assert.equal(pending().length, 0, "no timer while paused");
  render(); render();
  assert.equal(tree.find((node) => node.props.role === "img").props["aria-label"], "Match score 30 percent", "the frame holds");
  button.props.onClick();
  tree = render();
  assert.equal(pending().length, 1, "Play demo resumes");
  assert.equal(text(tree.find((node) => node.type === "Button")), "Pause demo");
}));

test("reduced motion shows the first example complete and still, without the button", () => withTimers(async ({ pending }) => {
  const render = await demoHarness({ reduced: true });
  const tree = render();
  render();
  assert.equal(pending().length, 0);
  assert.ok(!tree.some((node) => node.type === "Button"));
  assert.equal(text(tree.find((node) => node.type === "h3")), "Software Engineering Intern");
  assert.equal(tree.find((node) => node.props.role === "img").props["aria-label"], "Match score 75 percent");
  assert.ok(tree.filter((node) => node.type === "li").every((row) => row.props.className.includes("opacity-100")));
  assert.ok(tree.some((node) => text(node) === "3 of 4 requirements met · 75 / 100 pts"));
}));

test("the matching section has the mockup heading, copy and three points", async () => {
  const { MatchingSection } = await load("../src/components/landing/matching-section.tsx", { "react/jsx-runtime": runtime, "./match-demo": { MatchDemo: "MatchDemo" } });
  const tree = nodes(MatchingSection());
  assert.equal(text(tree.find((node) => node.type === "h2")), "See exactly where you stand, before you apply.");
  assert.ok(tree.some((node) => node.type === "p" && text(node).startsWith("Upload your CV once.")));
  assert.deepEqual(tree.filter((node) => node.type === "li").map(text), [
    "Eligibility from your degree and study year", "Every score explained, requirement by requirement", "Works without any AI service; nothing is invented",
  ]);
  assert.ok(tree.some((node) => node.type === "MatchDemo"));
});

test("the public layout keeps header, footer and pages in one column and lets only full-bleed children span the width", async () => {
  const { default: PublicLayout } = await load("../src/app/(public)/layout.tsx", {
    "react/jsx-runtime": runtime, "next/link": { default: "Link" }, "@/components/brand/brand-logo": { BrandLogo: "BrandLogo" },
    "@/components/navigation/public-nav": { PublicNav: "PublicNav" }, "@/lib/company-viewer": { getPublicViewer: async () => null },
  });
  const tree = nodes(await PublicLayout({ children: "page" }));
  const column = "mx-auto w-full max-w-7xl px-6 sm:px-10 lg:px-14";
  const parentOf = (target) => tree.find((node) => [node.props.children].flat().includes(target));
  for (const tag of ["header", "footer"]) assert.equal(parentOf(tree.find((node) => node.type === tag)).props.className, column, tag + " keeps the 80rem column");
  const footer = nodes(tree.find((node) => node.type === "footer"));
  const footerNav = footer.find((node) => node.type === "nav");
  assert.equal(footerNav?.props["aria-label"], "Footer", "small footer links sit in a labelled nav");
  const extensionLink = nodes(footerNav).find((node) => node.props.href === "/extension");
  assert.equal(extensionLink?.props.children, "Browser extension");
  const footerLinks = nodes(footerNav).filter((node) => typeof node.props.href === "string");
  assert.deepEqual(footerLinks.map((node) => node.props.href), ["/privacy", "/extension"], "Privacy first, then Browser extension, in one nav");
  assert.equal(new Set(footerLinks.map((node) => node.props.className)).size, 1, "both links share one quiet style");
  assert.doesNotMatch(extensionLink.props.className, /text-(accent|primary)|bg-|font-(semibold|bold)/, "as quiet as the footer text (text-xs text-muted from the footer)");
  assert.match(footer[0].props.className, /text-xs text-muted/);
  assert.ok(!/max-w|px-|100vw|w-screen/.test(tree[0].props.className), "the outer frame is full width");
  const main = tree.find((node) => node.type === "main");
  assert.equal(main.props.className, "public-grid flex-1");
  assert.equal(main.props.id, "main-content");
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const grid = css.slice(css.indexOf("@utility public-grid"), css.indexOf("@utility full-bleed"));
  assert.match(grid, /minmax\(0, calc\(80rem - 2 \* var\(--public-gutter\)\)\)/, "content column = max-w-7xl minus the gutters");
  assert.match(grid, /--public-gutter: 1\.5rem;[\s\S]*width >= 40rem\) \{ --public-gutter: 2\.5rem; \}[\s\S]*width >= 64rem\) \{ --public-gutter: 3\.5rem; \}/, "gutters match px-6 / sm:px-10 / lg:px-14");
  assert.match(grid, /& > :where\(:not\(\.full-bleed\)\) \{ grid-column: content;/);
  assert.ok(!/100vw|w-screen/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "no 100vw in any rule");
});
