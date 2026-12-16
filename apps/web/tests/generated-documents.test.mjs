import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const cache = new Map();
/** Loads a module and its relative imports; other imports come from `deps`. */
function load(url, deps = {}) {
  const key = url.href;
  if (cache.has(key) && !Object.keys(deps).length) return cache.get(key);
  const exports = {};
  if (!Object.keys(deps).length) cache.set(key, exports);
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  new Function("require", "exports", outputText)(name => {
    if (name in deps) return deps[name];
    assert.ok(name.startsWith("."), "unexpected import " + name);
    return load(new URL(name + ".ts", url));
  }, exports);
  return exports;
}
const file = path => new URL(path, import.meta.url);
const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree && typeof tree === "object" ? [tree, ...nodes(tree.props?.children)] : [];
const text = tree => Array.isArray(tree) ? tree.map(text).join("") : tree && typeof tree === "object" ? text(tree.props?.children) : typeof tree === "string" || typeof tree === "number" ? String(tree) : "";

const names = load(file("../src/lib/document-filename.ts"));
const generated = load(file("../src/lib/generated-documents.ts"));
const pdfModel = load(file("../src/lib/resume-pdf.ts"));
const { workspaceProxy } = load(file("../src/lib/api/workspace-proxy.ts"));
const { tailoredPdf } = load(file("../src/lib/ats.ts"));

const origin = "https://interncalling.example";
const id = "00000000-0000-4000-8000-0000000000a1";
const other = "00000000-0000-4000-8000-0000000000b2";
const cv = { id, kind: "resume", title: "Data Intern", organization: "Acme Labs", filename: "CV - Ada Lovelace - Acme Labs - Data Intern.pdf", opportunity_id: other, created_at: "2026-12-14T09:30:00Z", size_bytes: 2048 };
const letter = { ...cv, id: other, kind: "cover-letter", title: "Research Assistant", organization: "", filename: "Cover letter - Research Assistant.pdf", created_at: "2026-12-15T09:30:00Z" };

test("the file name rule is the same in the web and the API: one shared list of cases", () => {
  const cases = JSON.parse(readFileSync(file("../../api/tests/fixtures/document_filenames.json"), "utf8"));
  assert.ok(cases.length >= 10);
  for (const { input, filename, disposition } of cases) {
    assert.equal(names.documentFileName(input), filename, JSON.stringify(input));
    assert.equal(names.contentDisposition(filename, "attachment"), disposition);
  }
  const python = readFileSync(file("../../api/src/opportunity_api/documents/filename.py"), "utf8");
  assert.match(python, /MAX_DOCUMENT_FILENAME = 120/);
  assert.match(python, /PREFIX: dict\[str, str\] = \{"resume": "CV", "cover-letter": "Cover letter"\}/);
});

test("the client lists, links and deletes through the same-origin proxy, never with a token in the URL", async () => {
  const calls = [];
  const transport = async (url, init = {}) => {
    calls.push([url, init.method ?? "GET"]);
    if (init.method === "DELETE") return url.endsWith(other) ? Response.json({ error: { code: "storage_unavailable" } }, { status: 503 }) : new Response(null, { status: url.endsWith(id) ? 204 : 404 });
    return Response.json([cv, { ...cv, id: "not-a-uuid" }, { ...letter, kind: "essay" }, letter]);
  };
  assert.deepEqual(await generated.listGeneratedDocuments(transport), [cv, letter], "malformed rows are dropped");
  assert.deepEqual(calls[0], ["/api/backend/workspace/generated-documents", "GET"]);
  assert.equal(generated.generatedDocumentHref(id), `/api/backend/workspace/generated-documents/${id}/pdf`);
  await generated.deleteGeneratedDocument(id, transport);
  await generated.deleteGeneratedDocument("00000000-0000-4000-8000-0000000000c3", transport); // 404: already gone
  await assert.rejects(generated.deleteGeneratedDocument(other, transport), /storage_unavailable/);
  assert.ok(calls.every(([url]) => url.startsWith("/api/backend/") && !/token|access|key=/i.test(url)));
  await assert.rejects(generated.listGeneratedDocuments(async () => new Response("no", { status: 503 })));
  assert.equal(generated.generatedDocumentError("unauthorized"), "Sign in again to delete this document.");
  assert.equal(generated.generatedDocumentError("storage_unavailable"), "This document could not be deleted. Try again.");
});

const proxyRequest = (path, method = "GET", headers = {}, body) => new Request(origin + "/api/backend/" + path, { method, headers, ...(body ? { body } : {}) });
const deps = transport => ({ baseUrl: "https://api.example", token: async () => "verified-session-token", transport });

test("the proxy allows only the owner's list, PDF and delete routes and keeps the stored file name", async () => {
  const upstream = [];
  const transport = async (url, init) => {
    upstream.push([String(url), init.method, init.headers.Authorization]);
    if (String(url).endsWith("/pdf")) return new Response("%PDF", { headers: { "Content-Type": "application/pdf", "Content-Disposition": names.contentDisposition("CV - Ștefan - Acme - Data Intern.pdf", "attachment") } });
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json([cv]);
  };
  const list = await workspaceProxy(proxyRequest("workspace/generated-documents"), ["workspace", "generated-documents"], deps(transport));
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), [cv]);
  const pdf = await workspaceProxy(proxyRequest(`workspace/generated-documents/${id}/pdf`), ["workspace", "generated-documents", id, "pdf"], deps(transport));
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-disposition"), names.contentDisposition("CV - Ștefan - Acme - Data Intern.pdf", "attachment"));
  assert.equal(pdf.headers.get("cache-control"), "private, no-store");
  const removed = await workspaceProxy(proxyRequest(`workspace/generated-documents/${id}`, "DELETE", { Origin: origin }), ["workspace", "generated-documents", id], deps(transport));
  assert.equal(removed.status, 204);
  const forged = await workspaceProxy(proxyRequest(`workspace/generated-documents/${id}`, "DELETE", { Origin: "https://evil.example" }), ["workspace", "generated-documents", id], deps(transport));
  assert.equal(forged.status, 403, "deleting needs the app's own origin");
  for (const [path, method] of [[["workspace", "generated-documents", "not-a-uuid", "pdf"], "GET"], [["workspace", "generated-documents"], "DELETE"], [["workspace", "generated-documents", id], "PATCH"], [["workspace", "generated-documents", id], "GET"]]) {
    assert.equal((await workspaceProxy(proxyRequest(path.join("/"), method, { Origin: origin, "Content-Type": "application/json" }, method === "PATCH" ? "{}" : undefined), path, deps(transport))).status, 404, path.join("/") + " " + method);
  }
  assert.deepEqual(upstream.map(([url, method, auth]) => [url.replace("https://api.example", ""), method, auth]), [
    ["/api/v1/workspace/generated-documents", "GET", "Bearer verified-session-token"],
    [`/api/v1/workspace/generated-documents/${id}/pdf`, "GET", "Bearer verified-session-token"],
    [`/api/v1/workspace/generated-documents/${id}`, "DELETE", "Bearer verified-session-token"],
  ]);
});

test("a generated PDF carries X-Document-Id through the proxy, and the ATS panel learns it was saved", async () => {
  const jobId = "00000000-0000-4000-8000-0000000000d4";
  const reply = documentId => async url => String(url).includes("/documents/")
    ? new Response("%PDF", { headers: { "Content-Type": "application/pdf", ...(documentId ? { "X-Document-Id": documentId } : {}) } })
    : Response.json({ title: "Data Intern", organization: "Acme", full_name: "Ada Lovelace" });
  const request = () => proxyRequest(`workspace/documents/${jobId}/resume`, "POST", { Origin: origin, "Content-Type": "application/json" }, "{}");
  const path = ["workspace", "documents", jobId, "resume"];
  assert.equal((await workspaceProxy(request(), path, deps(reply(id)))).headers.get("x-document-id"), id);
  assert.equal((await workspaceProxy(request(), path, deps(reply(null)))).headers.get("x-document-id"), null, "not saved: no header");
  assert.equal((await workspaceProxy(request(), path, deps(reply("x\r\nSet-Cookie: a")))).headers.get("x-document-id"), null, "only a UUID is forwarded");

  const pdf = headers => async () => new Response("%PDF", { headers: { "Content-Type": "application/pdf", ...headers } });
  assert.equal((await tailoredPdf(jobId, "resume", [], pdf({ "X-Document-Id": id }))).documentId, id);
  assert.equal((await tailoredPdf(jobId, "resume", [], pdf({}))).documentId, null);
  const panel = readFileSync(file("../src/components/jobs/ats-panel.tsx"), "utf8");
  assert.match(panel, /setSaved\(documentId !== null\)/);
  assert.match(panel, /\{saved && !busy && <p className="basis-full text-sm text-muted">Saved in <Link href="\/resumes#tailored"[^>]*>Resumes<\/Link><\/p>\}/);
});

/** Minimal hooks: state and refs by call order; effects are collected and run on demand. */
function harness(props = {}) {
  let slots = [], cursor = 0, effects = [];
  const react = {
    useState(initial) { const slot = cursor++; if (!(slot in slots)) slots[slot] = typeof initial === "function" ? initial() : initial; return [slots[slot], next => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }]; },
    useRef() { const slot = cursor++; if (!(slot in slots)) slots[slot] = { current: null }; return slots[slot]; },
    useEffect(effect) { effects.push(effect); },
  };
  const { TailoredDocuments } = load(file("../src/components/resumes/tailored-documents.tsx"), {
    react, "react/jsx-runtime": runtime, "@/lib/generated-documents": generated, "@/lib/resume-pdf": pdfModel,
    "@/components/ui/badge": { Badge: "Badge" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
  });
  const render = () => { cursor = 0; effects = []; return TailoredDocuments(props); };
  const settle = async () => { render(); effects.forEach(effect => effect()); await new Promise(resolve => setTimeout(resolve, 0)); return render(); };
  return { render, settle };
}
const byLabel = (tree, label) => nodes(tree).find(node => node.props?.["aria-label"] === label);
const button = (tree, name) => nodes(tree).find(node => node.type === "Button" && text(node) === name);

test("Tailored for jobs lists each document as a card with its kind, job, company, date and actions", async () => {
  const f = harness({ transport: async () => Response.json([letter, cv]) });
  assert.match(text(f.render()), /Loading your tailored documents…/);
  const tree = await f.settle();
  const section = nodes(tree).find(node => node.type === "section");
  assert.equal(section.props.id, "tailored");
  assert.equal(nodes(tree).find(node => node.type === "h2").props.children, "Tailored for jobs");
  const cards = nodes(tree).filter(node => node.type === "article");
  assert.deepEqual(cards.map(card => card.props["aria-label"]), ["Cover letter for Research Assistant", "CV for Data Intern"], "newest first, as the API sends them");
  const card = cards[1];
  assert.equal(nodes(card).find(node => node.type === "Badge").props.children, "CV");
  assert.equal(nodes(card).find(node => node.type === "h3").props.children, "Data Intern");
  assert.match(text(card), /Acme Labs/);
  const time = nodes(card).find(node => node.type === "time");
  assert.deepEqual([time.props.dateTime, time.props.children], [cv.created_at, "14 Dec 2026"]);
  const download = byLabel(card, "Download CV for Data Intern");
  assert.equal(download.type, "a");
  assert.equal(download.props.href, `/api/backend/workspace/generated-documents/${id}/pdf`);
  assert.equal(download.props.download, cv.filename);
  assert.ok(byLabel(card, "Delete CV for Data Intern"));
  assert.equal(nodes(cards[0]).find(node => node.type === "Badge").props.children, "Cover letter");
  assert.ok(!/Acme/.test(text(cards[0])), "no company line when the posting had none");
});

test("with nothing generated yet, the section says how to get one", async () => {
  const tree = await harness({ transport: async () => Response.json([]) }).settle();
  assert.match(text(tree), /Generate a tailored CV from any job to keep it here\./);
  assert.ok(!nodes(tree).some(node => node.type === "article"));
});

test("a failed load shows an alert with Try again, which loads again", async () => {
  let fail = true;
  const f = harness({ transport: async () => fail ? new Response("no", { status: 503 }) : Response.json([cv]) });
  let tree = await f.settle();
  assert.equal(nodes(tree).find(node => node.props?.role === "alert").props.children, "Your tailored documents could not be loaded.");
  fail = false;
  button(tree, "Try again").props.onClick();
  tree = await f.settle();
  assert.equal(nodes(tree).filter(node => node.type === "article").length, 1);
});

test("Delete asks first; Keep cancels; Confirm delete removes the card and announces it", async () => {
  const calls = [];
  const f = harness({ transport: async (url, init = {}) => { calls.push([url, init.method ?? "GET"]); return init.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json([letter, cv]); } });
  let tree = await f.settle();
  byLabel(tree, "Delete CV for Data Intern").props.onClick();
  tree = f.render();
  const group = byLabel(tree, "Confirm deleting CV for Data Intern");
  assert.equal(group.props.role, "group");
  assert.match(text(group), /Delete this CV\?/);
  assert.equal(byLabel(tree, "Delete CV for Data Intern").props["aria-expanded"], true);
  const focused = [];
  globalThis.document = { getElementById: elementId => ({ focus: () => focused.push(elementId) }) };
  try { button(group, "Keep").props.onClick(); } finally { delete globalThis.document; }
  assert.deepEqual(focused, [`delete-${id}`], "focus returns to the card's Delete button");
  tree = f.render();
  assert.equal(byLabel(tree, "Confirm deleting CV for Data Intern"), undefined, "Keep closes the question, nothing is deleted");
  assert.equal(calls.filter(([, method]) => method === "DELETE").length, 0);

  byLabel(tree, "Delete CV for Data Intern").props.onClick();
  button(byLabel(f.render(), "Confirm deleting CV for Data Intern"), "Confirm delete").props.onClick();
  await new Promise(resolve => setTimeout(resolve, 0));
  tree = f.render();
  assert.deepEqual(calls.at(-1), [`/api/backend/workspace/generated-documents/${id}`, "DELETE"]);
  assert.deepEqual(nodes(tree).filter(node => node.type === "article").map(card => card.props["aria-label"]), ["Cover letter for Research Assistant"]);
  assert.equal(nodes(tree).find(node => node.props?.role === "status").props.children, "Deleted the CV for Data Intern.");
});

test("a failed delete keeps the card and shows the error inside it", async () => {
  const f = harness({ transport: async (url, init = {}) => init.method === "DELETE" ? Response.json({ error: { code: "storage_unavailable" } }, { status: 503 }) : Response.json([cv]) });
  await f.settle();
  byLabel(f.render(), "Delete CV for Data Intern").props.onClick();
  button(byLabel(f.render(), "Confirm deleting CV for Data Intern"), "Confirm delete").props.onClick();
  await new Promise(resolve => setTimeout(resolve, 0));
  const card = nodes(f.render()).find(node => node.type === "article");
  assert.ok(card, "the card stays");
  assert.equal(nodes(card).find(node => node.props?.role === "alert").props.children, "This document could not be deleted. Try again.");
});

test("Resumes shows Tailored for jobs below the uploaded CVs", async () => {
  const { default: Page } = load(file("../src/app/(workspace)/resumes/page.tsx"), { "react/jsx-runtime": runtime,
    "@/lib/auth/account": { requireAccount: async () => {} }, "@/components/resumes/resume-library": { ResumeLibrary: "ResumeLibrary" },
    "@/components/resumes/tailored-documents": { TailoredDocuments: "TailoredDocuments" } });
  assert.deepEqual(nodes(await Page()).filter(node => typeof node.type === "string" && /^[A-Z]/.test(node.type)).map(node => node.type), ["ResumeLibrary", "TailoredDocuments"]);
});
