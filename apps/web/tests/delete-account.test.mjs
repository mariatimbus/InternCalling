import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function load(file, deps = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  const exports = {};
  new Function("require", "exports", outputText)(name => { assert.ok(name in deps, "unexpected import " + name); return deps[name]; }, exports);
  return exports;
}
const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree && typeof tree === "object" ? [tree, ...nodes(tree.props?.children)] : [];
const text = tree => Array.isArray(tree) ? tree.map(text).join("") : tree && typeof tree === "object" ? text(tree.props?.children) : typeof tree === "string" || typeof tree === "number" ? String(tree) : "";
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

const deletion = await load("../src/lib/account-deletion.ts");
const EMAIL = "Ada.Lovelace@Example.com";

/** Hooks by call order; effects run on demand, with their cleanups. */
async function fixture({ remove, disconnect, signOut, email = EMAIL } = {}) {
  const slots = []; let cursor = 0, effects = [], cleanups = [];
  const react = {
    useState(initial) { const slot = cursor++; if (!(slot in slots)) slots[slot] = initial; return [slots[slot], next => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }]; },
    useRef(initial = null) { const slot = cursor++; if (!(slot in slots)) slots[slot] = { current: initial }; return slots[slot]; },
    useId() { return "id-" + cursor++; },
    useEffect(effect) { effects.push(effect); },
  };
  const calls = [];
  const { DeleteAccount } = await load("../src/components/settings/delete-account.tsx", {
    react, "react/jsx-runtime": runtime,
    "@/app/(workspace)/settings/actions": { deleteAccount: () => assert.fail("the injected action is used") },
    "@/components/auth/auth-boundary": { useAuthConfiguration: () => null },
    "@/components/ui/button": { Button: "Button" }, "@/components/ui/input": { Input: "Input" },
    "@/lib/account-deletion": deletion,
    "@/lib/auth/supabase-browser": { createBrowserSupabaseClient: () => assert.fail("the injected sign-out is used") },
    "@/lib/extension": { disconnectExtension: () => assert.fail("the injected disconnect is used") },
  });
  const props = {
    email,
    remove: async typed => { calls.push(["remove", typed]); return remove ? remove(typed) : { ok: true }; },
    disconnect: async () => { calls.push(["disconnect"]); if (disconnect) return disconnect(); return true; },
    signOut: async () => { calls.push(["signOut"]); if (signOut) return signOut(); },
    navigate: path => calls.push(["navigate", path]),
  };
  const dialog = { open: false, showModal() { this.open = true; calls.push(["showModal"]); }, close() { this.open = false; calls.push(["close"]); } };
  const focus = name => ({ focus: () => calls.push(["focus", name]) });
  const render = () => {
    cursor = 0; effects = [];
    const tree = nodes(DeleteAccount(props));
    // Attach the DOM stand-ins the refs point to.
    for (const node of tree) {
      if (node.type === "dialog") node.props.ref.current ??= dialog;
      if (node.type === "Button" && text(node) === "Cancel") node.props.ref.current = focus("Cancel");
      if (node.type === "Button" && text(node) === "Delete account") node.props.ref.current ??= focus("Delete account");
    }
    return tree;
  };
  const settle = () => { render(); cleanups.forEach(cleanup => cleanup?.()); cleanups = effects.map(effect => effect()); return render(); };
  const button = (tree, name) => tree.find(node => node.type === "Button" && text(node).trim() === name);
  const field = tree => tree.find(node => node.type === "Input");
  const type = value => field(render()).props.onChange({ target: { value } });
  const submit = async () => { render().find(node => node.type === "form").props.onSubmit({ preventDefault() {} }); await tick(); await tick(); };
  return { render, settle, button, field, type, submit, calls, dialog };
}

test("Danger zone opens a dialog that explains what is deleted; focus starts on Cancel", async () => {
  const f = await fixture();
  let tree = f.settle();
  const section = tree.find(node => node.type === "section");
  assert.match(text(section), /Danger zone/);
  assert.equal(tree.some(node => node.type === "form"), false, "closed: no form content");
  f.button(tree, "Delete account").props.onClick();
  tree = f.settle();
  assert.deepEqual(f.calls.slice(0, 2), [["showModal"], ["focus", "Cancel"]]);
  const dialog = tree.find(node => node.type === "dialog");
  assert.equal(dialog.props["aria-labelledby"], tree.find(node => node.type === "h2" && text(node) === "Delete your account?").props.id);
  const description = text(tree.find(node => node.props?.id === dialog.props["aria-describedby"]));
  for (const item of ["profile", "uploaded CVs", "Tailored CVs and cover letters", "applications", "saved searches", "cannot be undone"]) assert.match(description, new RegExp(item, "i"));
  assert.equal(f.field(tree).props.label, `Type ${EMAIL} to confirm`);
});

test("Delete my account stays disabled until the account email is typed (trimmed, any case)", async () => {
  const f = await fixture();
  f.settle(); f.button(f.render(), "Delete account").props.onClick(); f.settle();
  const final = () => f.button(f.render(), "Delete my account");
  assert.equal(final().props.disabled, true);
  for (const typed of ["ada", "someone@example.com", "Ada.Lovelace@Example.co"]) { f.type(typed); assert.equal(final().props.disabled, true, typed); }
  f.type("  ada.lovelace@example.COM ");
  assert.equal(final().props.disabled, false);
  f.type("x");
  await f.submit();
  assert.equal(f.calls.some(([name]) => name === "remove"), false, "a mismatched submit does nothing");
});

test("Escape and Cancel close the dialog and return focus to Delete account", async () => {
  const f = await fixture();
  f.settle(); f.button(f.render(), "Delete account").props.onClick(); f.settle();
  f.type(EMAIL);
  let prevented = false;
  f.render().find(node => node.type === "dialog").props.onCancel({ preventDefault() { prevented = true; } });
  const tree = f.settle();
  assert.equal(prevented, true, "the dialog closes through state, not the browser");
  assert.equal(tree.some(node => node.type === "form"), false);
  assert.deepEqual(f.calls.slice(-2), [["close"], ["focus", "Delete account"]]);
  f.button(tree, "Delete account").props.onClick(); f.settle();
  assert.equal(f.field(f.render()).props.value, "", "reopening starts empty");
  f.button(f.render(), "Cancel").props.onClick();
  assert.equal(f.settle().some(node => node.type === "form"), false);
});

test("an API error shows inline and keeps the student signed in", async () => {
  const f = await fixture({ remove: async () => ({ ok: false, error: deletion.accountDeletionError(503) }) });
  f.settle(); f.button(f.render(), "Delete account").props.onClick(); f.settle();
  f.type(EMAIL);
  await f.submit();
  const tree = f.render();
  assert.equal(tree.find(node => node.props?.role === "alert").props.children, "We couldn't finish deleting your account. It is still active, so you can try again in a moment.");
  assert.deepEqual(f.calls.filter(([name]) => ["remove", "disconnect", "signOut", "navigate"].includes(name)), [["remove", EMAIL]]);
  assert.equal(f.button(tree, "Delete my account").props.disabled, false, "the student can retry");
  assert.equal(deletion.accountDeletionError(422), "That email doesn't match your account. Nothing was deleted.");
  assert.match(deletion.accountDeletionError(401), /Sign in again/);
});

test("success disconnects the extension, then signs out, then goes home with the notice; one request only", async () => {
  const f = await fixture();
  f.settle(); f.button(f.render(), "Delete account").props.onClick(); f.settle();
  f.type(` ${EMAIL} `);
  const form = f.render().find(node => node.type === "form");
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} }); // a double click
  assert.equal(f.button(f.render(), "Deleting…").props.disabled, true);
  assert.equal(f.button(f.render(), "Cancel").props.disabled, true);
  await tick(); await tick();
  assert.deepEqual(f.calls.filter(([name]) => ["remove", "disconnect", "signOut", "navigate"].includes(name)),
    [["remove", ` ${EMAIL} `], ["disconnect"], ["signOut"], ["navigate", "/?account-deleted=1"]]);
});

test("a missing or failing extension and a failing local sign-out still end on the home page", async () => {
  const f = await fixture({ disconnect: () => { throw new Error("no extension"); }, signOut: async () => { throw new Error("offline"); } });
  f.settle(); f.button(f.render(), "Delete account").props.onClick(); f.settle();
  f.type(EMAIL);
  await f.submit();
  assert.deepEqual(f.calls.at(-1), ["navigate", "/?account-deleted=1"]);
});

test("the server action checks the email, keeps the token server-side and maps API errors", async () => {
  class ApiError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
  let state = "ready"; const requests = []; let fail = null;
  const api = { request: async (path, init) => { requests.push([path, init]); if (fail) throw new ApiError(fail, "api_error"); } };
  const { deleteAccount } = await load("../src/app/(workspace)/settings/actions.ts", {
    "@supabase/supabase-js": { createClient: () => assert.fail("not used") },
    "@/lib/auth/account": { getVerifiedAuth: async () => assert.fail("not used"), getAccountState: async () => state === "ready" ? { kind: "ready", api, user: { emailAddress: EMAIL } } : { kind: state } },
    "@/lib/auth/server-config": { getPublicAuthConfig: () => null }, "@/lib/auth/supabase-server": { createServerSupabaseClient: async () => assert.fail("not used") },
    "@/lib/auth/password-change": {}, "@/lib/api/client": { ApiError }, "@/lib/account-deletion": deletion,
  });
  assert.deepEqual(await deleteAccount("someone@example.com"), { ok: false, error: deletion.accountDeletionError(422) });
  assert.equal(requests.length, 0, "a wrong email never reaches the API");
  assert.deepEqual(await deleteAccount(" ada.lovelace@example.com "), { ok: true });
  assert.deepEqual(requests.at(-1), ["/api/v1/me", { method: "DELETE", body: { confirm_email: "ada.lovelace@example.com" } }]);
  for (const [status, expected] of [[422, 422], [503, 503], [401, 401]]) {
    fail = status;
    assert.deepEqual(await deleteAccount(EMAIL), { ok: false, error: deletion.accountDeletionError(expected) });
  }
  state = "guest";
  assert.deepEqual(await deleteAccount(EMAIL), { ok: false, error: deletion.accountDeletionError(401) });
  const source = await readFile(new URL("../src/app/(workspace)/settings/actions.ts", import.meta.url), "utf8");
  assert.match(source, /^"use server";/);
  assert.doesNotMatch(source, /service_role|SERVICE_ROLE|access_token/);
});

test("the extension helper sends only interncalling:disconnect and never fails the flow", async () => {
  const { disconnectExtension, EXTENSION_ID, DISCONNECT_TIMEOUT_MS } = await load("../src/lib/extension.ts");
  assert.equal(EXTENSION_ID, "ognpcdbhjbmimanibcchekioicbmblik", "the one ID constant, from lib/extension.ts");
  assert.equal(DISCONNECT_TIMEOUT_MS, 1500);
  assert.equal(await disconnectExtension(), false, "no chrome: nothing to do");
  const sent = [];
  globalThis.chrome = { runtime: { sendMessage: (id, message, reply) => { sent.push([id, message]); reply({ ok: true }); } } };
  try {
    assert.equal(await disconnectExtension(), true);
    assert.deepEqual(sent, [[EXTENSION_ID, { type: "interncalling:disconnect" }]]);
    globalThis.chrome = { runtime: { lastError: { message: "Could not establish connection" }, sendMessage: (id, message, reply) => reply(undefined) } };
    assert.equal(await disconnectExtension(), false);
    globalThis.chrome = { runtime: { sendMessage: () => {} } };
    assert.equal(await disconnectExtension(5), false, "no answer times out");
    globalThis.chrome = { runtime: { sendMessage: () => { throw new Error("invalid id"); } } };
    assert.equal(await disconnectExtension(), false);
  } finally { delete globalThis.chrome; }
});

test("Settings shows the Danger zone last, and the home page shows the notice after a deletion", async () => {
  const settings = await readFile(new URL("../src/app/(workspace)/settings/page.tsx", import.meta.url), "utf8");
  assert.match(settings, /<ChangePasswordForm [^>]*\/><DeleteAccount email=\{user\.emailAddress\} \/><\/div>;/);
  const home = await readFile(new URL("../src/app/(public)/page.tsx", import.meta.url), "utf8");
  assert.match(home, /\(await searchParams\)\?\.\["account-deleted"\] === "1"/);
  assert.match(home, /\{accountDeleted && <p role="status"[^>]*>\{ACCOUNT_DELETED_NOTICE\}<\/p>\}/);
  assert.equal(deletion.ACCOUNT_DELETED_NOTICE, "Your account was deleted.");
  assert.equal(deletion.ACCOUNT_DELETED_PATH, "/?account-deleted=1");
});
