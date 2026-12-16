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
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");
const clean = (value) => value.replace(/\s+/g, " ").trim();

/** The paragraphs of "Privacy policy (draft for the web app's /privacy page)" in STORE.md, without Markdown bold. */
async function storePolicy() {
  const store = (await readFile(new URL("../../extension/STORE.md", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const start = store.indexOf("## Privacy policy (draft for the web app's /privacy page)");
  assert.ok(start >= 0, "the STORE.md section exists");
  const rest = store.slice(start).split("\n").slice(1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const quoted = (end < 0 ? rest : rest.slice(0, end)).filter((line) => line.startsWith(">")).map((line) => line.replace(/^>\s?/, ""));
  return quoted.join("\n").split(/\n\s*\n/).map((paragraph) => clean(paragraph.replace(/\*\*/g, ""))).filter(Boolean);
}

const page = await load("../src/app/(public)/privacy/page.tsx", { "react/jsx-runtime": runtime });
const tree = nodes(page.default());

test("/privacy shows every paragraph of the STORE.md privacy policy, word for word, and nothing else", async () => {
  const policy = await storePolicy();
  assert.ok(policy.length >= 6, "the section was read");
  const [title, ...paragraphs] = policy;
  assert.equal(clean(text(tree.find((node) => node.type === "h1"))), title, "the policy title is the h1");
  const rendered = tree.filter((node) => node.type === "p").map((node) => clean(text(node))).filter((value) => !value.startsWith("Last updated"));
  assert.deepEqual(rendered, paragraphs, "same paragraphs, same words, same order");
});

test("the page dates the policy, links the contact address and is indexable", () => {
  const nodesText = tree.map((node) => node.type === "p" ? clean(text(node)) : "");
  assert.ok(nodesText.includes("Last updated: 16 December 2026"));
  const mail = tree.find((node) => node.type === "a");
  assert.equal(mail.props.href, "mailto:interncalling.team@gmail.com");
  assert.equal(text(mail), "interncalling.team@gmail.com");
  assert.equal(page.metadata.title, "Privacy policy – InternCalling Autofill");
  assert.ok(page.metadata.description && page.metadata.description.length <= 160, "a short description");
  assert.equal(page.metadata.robots, undefined, "no noindex");
  assert.match(tree[0].props.className, /max-w-\[65ch\]/, "a reading-width column");
});

test("the public footer links to /privacy discreetly, and the proxy leaves /privacy public", async () => {
  const link = { __esModule: true, default: "Link" };
  const { default: PublicLayout } = await load("../src/app/(public)/layout.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/brand/brand-logo": { BrandLogo: "BrandLogo" },
    "@/components/navigation/public-nav": { PublicNav: "PublicNav" }, "@/lib/company-viewer": { getPublicViewer: async () => null },
  });
  const footer = nodes(await PublicLayout({ children: "page" })).find((node) => node.type === "footer");
  const privacy = nodes(footer).find((node) => node.type === "Link" && node.props.href === "/privacy");
  assert.equal(text(privacy), "Privacy");
  assert.match(privacy.props.className, /min-h-6/, "a 24px target");
  assert.doesNotMatch(privacy.props.className, /bg-|font-semibold/, "plain footer text, not a button");
  const proxy = await readFile(new URL("../src/proxy.ts", import.meta.url), "utf8");
  assert.doesNotMatch(proxy.slice(proxy.indexOf("matcher")), /privacy/, "no auth redirect for /privacy");
});
