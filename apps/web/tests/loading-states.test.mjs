import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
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
/** Renders function components too, so a loading page is checked down to its markup. */
const expand = (tree) => !tree || typeof tree !== "object" ? tree : typeof tree.type === "function" ? expand(tree.type(tree.props)) : { ...tree, props: { ...tree.props, children: [tree.props.children].flat(Infinity).map(expand) } };
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");

const skeleton = await load("../src/components/ui/loading-skeleton.tsx", { "react/jsx-runtime": runtime });

const routes = {
  "(workspace)/jobs": { search: true, tabs: 3 },
  "(workspace)/early-careers": { search: true, tabs: 0 },
  "(workspace)/applications": { search: false, tabs: 7 },
  "(workspace)/resumes": { search: false, tabs: 0 },
  "(companies)/companies": { search: true, tabs: 0, grid: true },
  "(companies)/companies/[slug]": { search: false, tabs: 0 },
  "(public)/explore": { search: true, tabs: 0 },
  "(public)/explore/[id]": { search: false, tabs: 0 },
};

/** Every placeholder is hidden from assistive tech, and every animation runs only with motion-safe. */
function assertAccessible(tree, label) {
  const all = nodes(tree);
  const status = all.filter((node) => node.props.role === "status");
  assert.equal(status.length, 1, label + ": one status region");
  const region = status[0];
  const announced = nodes(region).filter((node) => node.props.className === "sr-only");
  assert.equal(announced.length, 1, label + ": one screen-reader text");
  for (const child of [region.props.children].flat(Infinity).filter((node) => node && typeof node === "object" && node.props.className !== "sr-only")) {
    assert.ok(child.props["aria-hidden"] === "true" || [child.props.children].flat().every((card) => card?.props?.["aria-hidden"] === "true"), label + ": placeholders are aria-hidden");
  }
  for (const node of all) {
    const classes = String(node.props.className ?? "").split(/\s+/);
    assert.ok(!classes.some((name) => /^animate-/.test(name)), label + ": no animation outside motion-safe");
  }
  assert.ok(all.some((node) => String(node.props.className ?? "").split(/\s+/).includes("motion-safe:animate-pulse")), label + ": pulses with motion-safe");
  return { region, announced: text(announced[0]) };
}

test("each listed route has a loading.tsx shaped like its page, with an accessible status", async (t) => {
  for (const [route, shape] of Object.entries(routes)) {
    await t.test(route, async () => {
      const file = `../src/app/${route}/loading.tsx`;
      await access(new URL(file, import.meta.url));
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      assert.deepEqual([...source.matchAll(/^import .* from "([^"]+)";/gm)].map(([, name]) => name), ["@/components/ui/loading-skeleton"], "static markup only: no API, auth or data imports");
      assert.doesNotMatch(source, /fetch\(|async /, "no requests");
      const { default: Loading } = await load(file, { "react/jsx-runtime": runtime, "@/components/ui/loading-skeleton": skeleton });
      const tree = expand(Loading());
      const { region, announced } = assertAccessible(tree, route);
      assert.equal(announced, "Loading…");
      assert.equal(String(region.props["aria-busy"]), "true");
      const all = nodes(tree);
      assert.equal(all.some((node) => /rounded-full border border-border bg-surface/.test(node.props.className ?? "")), shape.search, "search bar placeholder");
      assert.equal(all.filter((node) => node.props.className === "h-9 w-24 rounded-full bg-border/30").length, shape.tabs, "tab placeholders");
      assert.equal(all.some((node) => /grid gap-4/.test(node.props.className ?? "")), !!shape.grid, "grid only for the company directory");
      assert.ok(all.filter((node) => /rounded-card border border-line bg-card/.test(node.props.className ?? "")).length >= 2, "a few cards");
    });
  }
});

test("the shared skeleton card is reused, and the profile skeleton keeps its label", async () => {
  const card = skeleton.SkeletonCard({});
  assert.equal(card.props["aria-hidden"], "true");
  assert.match(card.props.className, /motion-safe:animate-pulse/);
  const profile = expand(skeleton.LoadingSkeleton({ label: "Loading your profile", count: 2 }));
  const { announced } = assertAccessible(profile, "LoadingSkeleton");
  assert.equal(announced, "Loading your profile");
  assert.equal(nodes(profile).filter((node) => node.props["aria-hidden"] === "true").length, 2);
  const page = expand(skeleton.PageSkeleton({ count: 99, tabs: 99 }));
  assert.equal(nodes(page).filter((node) => /rounded-card/.test(node.props.className ?? "")).length, 8, "cards are capped");
});
