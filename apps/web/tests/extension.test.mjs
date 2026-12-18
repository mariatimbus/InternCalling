import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  new Function("require", "exports", "process", outputText)((name) => {
    assert.ok(name in dependencies, "unexpected import " + name);
    return dependencies[name];
  }, exports, process);
  return exports;
}

const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };

const LIVE = "https://interncalling.vercel.app";
const GREENHOUSE = "https://job-boards.greenhouse.io/acme/jobs/123";

async function loadExtension(env = {}) {
  const saved = {};
  for (const [key, value] of Object.entries(env)) { saved[key] = process.env[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  try { return await load("../src/lib/extension.ts"); }
  finally { for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
}

const extension = await loadExtension({ NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID: undefined, NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN: undefined });

/**
 * A fake Chromium page. `mode`: "installed" (the extension answers), "missing" (window.chrome without
 * runtime, as Chrome shows a page when no extension accepts it), "lastError", "silent" (never answers)
 * or "none" (Safari/Firefox: no window.chrome at all).
 */
function installBrowser(t, { mode = "installed", origin = LIVE, connected = false, connectReply = { ok: true, filled: 10, cv: true } } = {}) {
  const previous = { chrome: globalThis.chrome, window: globalThis.window, storage: Object.getOwnPropertyDescriptor(globalThis, "localStorage") };
  const sent = [], opened = [];
  const chromeRuntime = {
    lastError: undefined,
    sendMessage(id, message, callback) {
      sent.push({ id, message });
      if (mode === "silent") return;
      if (mode === "lastError") { chromeRuntime.lastError = { message: "Could not establish connection." }; callback(undefined); chromeRuntime.lastError = undefined; return; }
      queueMicrotask(() => callback(message.type === "interncalling:status" ? { ok: true, installed: true, version: "0.4.0", connected } : connectReply));
    },
  };
  if (mode === "none") delete globalThis.chrome;
  else globalThis.chrome = mode === "missing" ? { app: {} } : { runtime: chromeRuntime };
  globalThis.window = { location: { origin }, open: (...args) => { opened.push(args); return null; } };
  // Any storage use would throw: the token must never be stored.
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("localStorage must not be used"); } });
  t.after(() => {
    if (previous.chrome === undefined) delete globalThis.chrome; else globalThis.chrome = previous.chrome;
    globalThis.window = previous.window;
    if (previous.storage) Object.defineProperty(globalThis, "localStorage", previous.storage); else delete globalThis.localStorage;
  });
  return { sent, opened };
}

function hooks() {
  const values = [], refs = [], effects = [];
  let index = 0, refIndex = 0;
  return {
    effects,
    react: {
      useState(initial) { const slot = index++; if (!(slot in values)) values[slot] = typeof initial === "function" ? initial() : initial; return [values[slot], (next) => { values[slot] = typeof next === "function" ? next(values[slot]) : next; }]; },
      useRef(current) { const slot = refIndex++; return refs[slot] ??= { current }; },
      useEffect(effect) { effects.push(effect); },
    },
    render(Component, props) { index = 0; refIndex = 0; effects.length = 0; return Component(props); },
  };
}

const session = { access_token: "header.payload.signature", refresh_token: "refresh-secret", user: { id: "student" } };

/** Mounts ExtensionAutofill around a stand-in official link, runs its effect and waits for the status reply. */
async function mount({ config = { url: "https://project.supabase.co", key: "publishable" }, officialUrl = GREENHOUSE, getSession } = {}) {
  const h = hooks();
  const { ExtensionAutofill } = await load("../src/components/jobs/extension-autofill.tsx", {
    react: h.react, "react/jsx-runtime": runtime, "next/link": { __esModule: true, default: "Link" },
    "@/components/auth/auth-boundary": { useAuthConfiguration: () => config },
    "@/components/ui/button": { Button: "Button" },
    "@/lib/auth/supabase-browser": { createBrowserSupabaseClient: () => ({ auth: { getSession: getSession ?? (async () => ({ data: { session }, error: null })) } }) },
    "@/lib/extension": extension,
  });
  const props = { officialUrl, children: jsx("a", { href: officialUrl, children: "Apply on official site" }) };
  const render = () => nodes(h.render(ExtensionAutofill, props));
  render();
  for (const effect of [...h.effects]) effect();
  await flush();
  return { render };
}

const button = (tree) => tree.find((node) => node.type === "Button");
const status = (tree) => tree.find((node) => node.props.role === "status");

test("the autofill hosts are exactly the extension's content-script hosts, and the allowed origin is its only external one", async () => {
  const manifest = JSON.parse(await readFile(new URL("../../extension/manifest.json", import.meta.url), "utf8"));
  const hosts = manifest.content_scripts.flatMap(({ matches }) => matches).map((match) => new URL(match.replace("/*", "/")).hostname);
  assert.deepEqual([...extension.AUTOFILL_HOSTS].sort(), [...new Set(hosts)].sort());
  assert.ok(manifest.content_scripts.flatMap(({ matches }) => matches).every((match) => match.startsWith("https://")));
  assert.deepEqual(manifest.externally_connectable.matches, [extension.EXTENSION_SITE_ORIGIN + "/*"]);
  assert.equal(extension.EXTENSION_SITE_ORIGIN, LIVE);
});

test("extensionCanFill accepts only https links on exactly one of the listed hosts", () => {
  for (const url of [
    "https://boards.greenhouse.io/acme/jobs/1", "https://job-boards.greenhouse.io/acme/jobs/1", "https://job-boards.eu.greenhouse.io/acme/jobs/1",
    "https://jobs.lever.co/acme/abc", "https://jobs.eu.lever.co/acme/abc", "https://jobs.ashbyhq.com/acme/abc", "https://JOBS.LEVER.CO/acme",
  ]) assert.equal(extension.extensionCanFill(url), true, url);
  for (const url of [
    "http://jobs.lever.co/acme/abc", "https://evil.jobs.lever.co/acme", "https://jobs.lever.co.evil.com/acme", "https://lever.co/acme",
    "https://greenhouse.io/acme", "https://jobs.lever.co:8443/acme", "https://user:pass@jobs.lever.co/acme", "https://www.linkedin.com/jobs/1",
    "javascript:alert(1)", "jobs.lever.co/acme", "not a url", "", null, undefined,
  ]) assert.equal(extension.extensionCanFill(url), false, String(url));
});

test("the extension ID lives in one constant, read from the public variable with the store ID as fallback", async () => {
  assert.equal(extension.EXTENSION_ID, "ognpcdbhjbmimanibcchekioicbmblik");
  assert.equal(extension.EXTENSION_STORE_URL, "https://chromewebstore.google.com/detail/ognpcdbhjbmimanibcchekioicbmblik");
  const custom = await loadExtension({ NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID: "abcdefghijklmnopabcdefghijklmnop", NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN: "https://staging.example" });
  assert.equal(custom.EXTENSION_ID, "abcdefghijklmnopabcdefghijklmnop");
  assert.equal(custom.EXTENSION_SITE_ORIGIN, "https://staging.example");
  const empty = await loadExtension({ NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID: "", NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN: " " });
  assert.equal(empty.EXTENSION_ID, "ognpcdbhjbmimanibcchekioicbmblik", "an empty value in .env falls back");
  assert.equal(empty.EXTENSION_SITE_ORIGIN, LIVE);

  const files = [];
  async function walk(url) {
    for (const entry of await readdir(url, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), url);
      if (entry.isDirectory()) await walk(child); else files.push(child);
    }
  }
  await walk(new URL("../src/", import.meta.url));
  const withId = [];
  const oldId = ["gkejioepnnmm", "olgiibdpllflhphidbcb"].join("");
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.ok(!source.includes(oldId), "the old development ID is gone: " + file.pathname);
    if (source.includes(extension.EXTENSION_ID)) withId.push(file.pathname.replace(/^.*\/src\//, ""));
  }
  assert.deepEqual(withId, ["lib/extension.ts"]);
});

const NONE = { installed: false, connected: false };

test("extensionStatus reads no runtime, lastError, silence and odd replies as not installed", async (t) => {
  installBrowser(t, { mode: "none" });
  assert.deepEqual(await extension.extensionStatus(), NONE);
  globalThis.chrome = { app: {} };
  assert.deepEqual(await extension.extensionStatus(), NONE, "Chrome without an extension that accepts the site");
  globalThis.chrome = { runtime: { sendMessage() { throw new Error("Invalid extension id"); } } };
  assert.deepEqual(await extension.extensionStatus(), NONE);
  globalThis.chrome = { runtime: { sendMessage(id, message, callback) { callback({ ok: true }); } } };
  assert.deepEqual(await extension.extensionStatus(), NONE, "only installed: true counts");
});

test("extensionStatus gives up after the short timeout and reports lastError as not installed", async (t) => {
  const browser = installBrowser(t, { mode: "silent" });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = extension.extensionStatus();
  t.mock.timers.tick(extension.STATUS_TIMEOUT_MS);
  assert.deepEqual(await pending, NONE);
  assert.deepEqual(browser.sent, [{ id: extension.EXTENSION_ID, message: { type: "interncalling:status" } }]);
  t.mock.timers.reset();
  globalThis.chrome.runtime.sendMessage = (id, message, callback) => { globalThis.chrome.runtime.lastError = { message: "no" }; callback(undefined); };
  assert.deepEqual(await extension.extensionStatus(), NONE);
});

test("extensionConnect sends only the access token and maps the replies", async (t) => {
  const browser = installBrowser(t);
  assert.deepEqual(await extension.extensionConnect("access-token"), { ok: true });
  assert.deepEqual(browser.sent.at(-1), { id: extension.EXTENSION_ID, message: { type: "interncalling:connect", accessToken: "access-token" } });
  for (const [reply, result] of [
    [{ ok: false, error: "expired" }, { ok: false, error: "expired" }],
    [{ ok: false }, { ok: false, error: "unknown" }],
    [undefined, { ok: false, error: "not_installed" }],
  ]) {
    globalThis.chrome.runtime.sendMessage = (id, message, callback) => callback(reply);
    assert.deepEqual(await extension.extensionConnect("access-token"), result);
  }
});

test("each refused connect gets a friendly message", () => {
  const expired = "Your session expired. Reload the page and try again.";
  assert.equal(extension.connectErrorMessage("expired"), expired);
  assert.equal(extension.connectErrorMessage("unauthorized"), expired);
  assert.equal(extension.connectErrorMessage("unavailable"), "The extension can't reach InternCalling right now. Try again later.");
  for (const error of ["forbidden", "bad_request", "cancelled", "not_installed", "unknown"]) {
    assert.equal(extension.connectErrorMessage(error), "The extension couldn't get your details. You can still fill in the form yourself.", error);
  }
});

test("the button shows for a signed-in student on the live site in Chrome with the extension, on a supported form", async (t) => {
  const browser = installBrowser(t);
  const { render } = await mount();
  const tree = render();
  assert.equal(text(button(tree)), "Autofill with the InternCalling extension (opens the application in a new tab)");
  assert.equal(text(status(tree)), "On the application page, click Fill with InternCalling.");
  assert.ok(tree.some((node) => node.type === "a" && text(node) === "Apply on official site"), "the official link stays");
  assert.deepEqual(browser.sent, [{ id: extension.EXTENSION_ID, message: { type: "interncalling:status" } }], "the status is checked on mount");
});

test("nothing about the extension shows for visitors, other origins, Safari/Firefox or other application sites", async (t) => {
  for (const [label, options, page] of [
    ["visitor (no workspace)", {}, { config: null }],
    ["localhost", { origin: "http://localhost:3000" }, {}],
    ["preview deployment", { origin: "https://interncalling-git-feature.vercel.app" }, {}],
    ["Safari/Firefox", { mode: "none" }, {}],
    ["Workday link", {}, { officialUrl: "https://acme.wd3.myworkdayjobs.com/jobs/1" }],
    ["http link", {}, { officialUrl: "http://jobs.lever.co/acme/1" }],
  ]) {
    await t.test(label, async (st) => {
      const browser = installBrowser(st, options);
      const tree = (await mount(page)).render();
      assert.equal(button(tree), undefined);
      assert.equal(tree.some((node) => node.type === "Link" || node.type === "p"), false, "no install prompt either");
      assert.deepEqual(browser.sent, [], "the extension is not even asked");
      assert.ok(tree.some((node) => node.type === "a"), "the official link still renders");
    });
  }
});

test("without an answer the button is replaced by an install prompt linking to /extension", async (t) => {
  for (const mode of ["missing", "lastError"]) {
    await t.test(mode, async (st) => {
      installBrowser(st, { mode });
      const tree = (await mount()).render();
      assert.equal(button(tree), undefined);
      const prompt = tree.find((node) => node.type === "p");
      assert.match(text(prompt), /^Install the extension to fill this form automatically\. How to install$/);
      assert.equal(prompt.props.children.find((child) => child?.type === "Link").props.href, "/extension");
    });
  }
});

test("a click opens the official link at once, then sends only the access token", async (t) => {
  const browser = installBrowser(t);
  let sessionReads = 0;
  const { render } = await mount({ getSession: async () => { sessionReads++; return { data: { session }, error: null }; } });
  const logged = [];
  for (const method of ["log", "info", "warn", "error", "debug"]) t.mock.method(console, method, (...args) => logged.push(args));
  button(render()).props.onClick();
  assert.deepEqual(browser.opened, [[GREENHOUSE, "_blank", "noopener,noreferrer"]], "opened before any await, with the plain official URL");
  const sending = render();
  assert.equal(button(sending).props.disabled, true);
  assert.equal(text(status(sending)), "Sending your details to the extension…");
  await flush();
  assert.equal(sessionReads, 1);
  const connect = browser.sent.filter(({ message }) => message.type === "interncalling:connect");
  assert.deepEqual(connect, [{ id: extension.EXTENSION_ID, message: { type: "interncalling:connect", accessToken: session.access_token } }]);
  assert.ok(!JSON.stringify(browser.sent).includes(session.refresh_token), "never the refresh token");
  assert.ok(!browser.opened.flat().join(" ").includes(session.access_token), "never in a URL");
  assert.deepEqual(logged, [], "nothing is logged");
  const done = render();
  assert.equal(button(done).props.disabled, false);
  assert.equal(text(status(done)), "On the application page, click Fill with InternCalling.");
});

test("refused connects show a friendly message and the official link stays", async (t) => {
  for (const [reply, message] of [
    [{ ok: false, error: "expired" }, "Your session expired. Reload the page and try again."],
    [{ ok: false, error: "unauthorized" }, "Your session expired. Reload the page and try again."],
    [{ ok: false, error: "unavailable" }, "The extension can't reach InternCalling right now. Try again later."],
    [{ ok: false, error: "forbidden" }, "The extension couldn't get your details. You can still fill in the form yourself."],
    [{ ok: false, error: "cancelled" }, "The extension couldn't get your details. You can still fill in the form yourself."],
  ]) {
    await t.test(reply.error, async (st) => {
      const browser = installBrowser(st, { connectReply: reply });
      const { render } = await mount();
      button(render()).props.onClick();
      await flush();
      const tree = render();
      assert.equal(text(status(tree)), message);
      assert.equal(browser.opened.length, 1, "the application opened anyway");
      assert.ok(tree.some((node) => node.type === "a" && node.props.href === GREENHOUSE));
    });
  }
  await t.test("no session", async (st) => {
    const browser = installBrowser(st);
    const { render } = await mount({ getSession: async () => ({ data: { session: null }, error: null }) });
    button(render()).props.onClick();
    await flush();
    assert.equal(text(status(render())), "Your session expired. Reload the page and try again.");
    assert.equal(browser.sent.some(({ message }) => message.type === "interncalling:connect"), false, "nothing to send");
  });
});

test("Apply on official site also refreshes the extension, without blocking the link or changing the panel", async (t) => {
  const browser = installBrowser(t, { connected: true, connectReply: { ok: false, error: "unavailable" } });
  const { render } = await mount();
  const wrapper = render().find((node) => node.props.onClickCapture);
  assert.equal(wrapper.props.children.props.href, GREENHOUSE, "the official link is the wrapped child");
  assert.equal(wrapper.props.onClickCapture(), undefined, "returns at once; the link opens natively");
  await flush();
  assert.deepEqual(browser.sent.at(-1).message, { type: "interncalling:connect", accessToken: session.access_token });
  assert.equal(text(status(render())), "On the application page, click Fill with InternCalling.", "background refresh stays quiet");
  assert.deepEqual(browser.opened, [], "the native link opens the tab, not window.open");

  const missing = installBrowser(t, { mode: "missing" });
  const absent = (await mount()).render().find((node) => node.props.onClickCapture);
  assert.equal(absent, undefined, "no extension: the link click sends nothing");
  assert.deepEqual(missing.sent, []);
});

test("the detail panel wraps only an open posting's official link, and /extension explains installing", async () => {
  const detail = await readFile(new URL("../src/components/jobs/opportunity-detail-view.tsx", import.meta.url), "utf8");
  assert.match(detail, /listing\?\.is_active\s*\n?\s*\/\/[^\n]*\n\s*\? <ExtensionAutofill key=\{officialUrl\} officialUrl=\{officialUrl\}>\{officialLink\}<\/ExtensionAutofill> : officialLink/);
  const page = await readFile(new URL("../src/app/(public)/extension/page.tsx", import.meta.url), "utf8");
  assert.match(page, /EXTENSION_STORE_URL/);
  assert.match(page, /Fill with InternCalling/);
  const example = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(example, /^NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID=\r?$/m);
  assert.match(example, /^NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN=\r?$/m);
});

/** Holds every connect until the test answers it, to replay requests that finish out of order. */
function heldConnects({ connected = true } = {}) {
  const held = [];
  globalThis.chrome.runtime.sendMessage = (id, message, callback) => {
    if (message.type === "interncalling:connect") held.push({ message, answer: (reply) => callback(reply) });
    else callback({ ok: true, installed: true, connected });
  };
  return held;
}
const HINT = "On the application page, click Fill with InternCalling.";
const SENDING = "Sending your details to the extension…";

test("regression: Autofill, then Apply while it is pending, settles the button whichever reply comes first", async (t) => {
  for (const [label, order, replies, expected] of [
    ["Apply answers first", [1, 0], [{ ok: true }, { ok: true }], HINT],
    ["Autofill answers first", [0, 1], [{ ok: true }, { ok: true }], HINT],
    // The extension cancels the older connect when a newer one arrives: the newer one saves the details.
    ["Autofill cancelled by Apply, reverse order", [1, 0], [{ ok: false, error: "cancelled" }, { ok: true }], HINT],
    ["Autofill cancelled by Apply, same order", [0, 1], [{ ok: false, error: "cancelled" }, { ok: true }], HINT],
    ["Autofill fails for another reason", [1, 0], [{ ok: false, error: "unavailable" }, { ok: true }], "The extension can't reach InternCalling right now. Try again later."],
  ]) {
    await t.test(label, async (st) => {
      installBrowser(st);
      const { render } = await mount();
      const held = heldConnects();
      button(render()).props.onClick();
      await flush();
      render().find((node) => node.props.onClickCapture).props.onClickCapture();
      await flush();
      assert.equal(held.length, 2, "both connects reached the extension");
      assert.equal(button(render()).props.disabled, true);
      assert.equal(text(status(render())), SENDING);
      for (const index of order) { held[index].answer(replies[index]); await flush(); }
      const tree = render();
      assert.equal(button(tree).props.disabled, false, "the button is usable again");
      assert.equal(text(status(tree)), expected);
    });
  }
});

test("two quick Autofill clicks open one tab and send one connect; the button works again once it settles", async (t) => {
  const browser = installBrowser(t);
  const { render } = await mount();
  const held = heldConnects();
  const first = button(render());
  first.props.onClick();
  first.props.onClick(); // same render: the button is not disabled yet, the synchronous guard stops the second click
  await flush();
  assert.equal(browser.opened.length, 1, "a single window.open");
  assert.equal(held.length, 1, "a single connect");
  assert.equal(text(status(render())), SENDING);
  held[0].answer({ ok: false, error: "unavailable" });
  await flush();
  assert.equal(button(render()).props.disabled, false);
  assert.equal(text(status(render())), "The extension can't reach InternCalling right now. Try again later.");

  const again = button(render());
  again.props.onClick();
  again.props.onClick();
  await flush();
  assert.equal(browser.opened.length, 2, "the guard is cleared once the request finishes");
  assert.equal(held.length, 2);
  held[1].answer({ ok: true });
  await flush();
  assert.equal(button(render()).props.disabled, false);
  assert.equal(text(status(render())), HINT);
});

test("the guard is cleared even when reading the session fails", async (t) => {
  const browser = installBrowser(t);
  const { render } = await mount({ getSession: async () => { throw new Error("offline"); } });
  button(render()).props.onClick();
  await flush();
  assert.equal(text(status(render())), "Your session expired. Reload the page and try again.");
  button(render()).props.onClick();
  await flush();
  assert.equal(browser.opened.length, 2, "a later click opens the application again");
});

test("Apply without Autofill in flight refreshes quietly: never pending, and a failure shows nothing", async (t) => {
  installBrowser(t);
  const { render } = await mount();
  const held = heldConnects();
  const capture = render().find((node) => node.props.onClickCapture).props.onClickCapture;
  capture();
  await flush();
  assert.equal(held.length, 1);
  assert.equal(button(render()).props.disabled, false);
  assert.equal(text(status(render())), HINT);
  held[0].answer({ ok: false, error: "expired" });
  await flush();
  assert.equal(button(render()).props.disabled, false);
  assert.equal(text(status(render())), HINT);
  // Autofill afterwards still reports its own outcome.
  button(render()).props.onClick();
  await flush();
  held[1].answer({ ok: false, error: "expired" });
  await flush();
  assert.equal(text(status(render())), "Your session expired. Reload the page and try again.");
  assert.equal(button(render()).props.disabled, false);
});

const connects = (browser) => browser.sent.filter(({ message }) => message.type === "interncalling:connect");
const applyClick = (render) => render().find((node) => node.props.onClickCapture).props.onClickCapture();

test("the status parser reads connected only from a boolean true", async (t) => {
  installBrowser(t);
  for (const [reply, expected] of [
    [{ ok: true, installed: true, connected: true }, { installed: true, connected: true }],
    [{ ok: true, installed: true, connected: false }, { installed: true, connected: false }],
    [{ ok: true, installed: true }, { installed: true, connected: false }],
    [{ ok: true, installed: true, connected: "true" }, { installed: true, connected: false }],
    [{ ok: true, installed: true, connected: 1 }, { installed: true, connected: false }],
    [{ ok: true, installed: true, connected: null }, { installed: true, connected: false }],
    [{ ok: true, installed: false, connected: true }, NONE],
    [{ ok: true, connected: true }, NONE],
  ]) {
    globalThis.chrome.runtime.sendMessage = (id, message, callback) => callback(reply);
    assert.deepEqual(await extension.extensionStatus(), expected, JSON.stringify(reply));
  }
});

test("regression: Apply after Disconnect in the popup sends no connect and no token", async (t) => {
  const browser = installBrowser(t, { connected: false });
  const { render } = await mount();
  assert.equal(applyClick(render), undefined, "returns at once; the link opens natively");
  await flush();
  assert.deepEqual(connects(browser), [], "no connect message");
  assert.ok(!JSON.stringify(browser.sent).includes(session.access_token), "the token never leaves the page");
  assert.deepEqual(browser.sent.map(({ message }) => message.type), ["interncalling:status", "interncalling:status"], "only status: on mount and on Apply");
  assert.deepEqual(browser.opened, [], "the native link opens the one tab");
  assert.equal(text(status(render())), HINT, "no delay or error shown");
  assert.equal(button(render()).props.disabled, false);
});

test("Apply while connected sends exactly one connect with only the access token", async (t) => {
  const browser = installBrowser(t, { connected: true });
  const { render } = await mount();
  applyClick(render);
  await flush();
  assert.deepEqual(connects(browser), [{ id: extension.EXTENSION_ID, message: { type: "interncalling:connect", accessToken: session.access_token } }]);
  assert.ok(!JSON.stringify(browser.sent).includes(session.refresh_token));
  assert.deepEqual(browser.opened, []);
  assert.equal(text(status(render())), HINT);
});

test("Apply asks again each time: a Disconnect after the page loaded stops the refresh", async (t) => {
  const browser = installBrowser(t, { connected: true });
  const { render } = await mount();
  let connected = true;
  const original = globalThis.chrome.runtime.sendMessage;
  globalThis.chrome.runtime.sendMessage = (id, message, callback) => message.type === "interncalling:status"
    ? (browser.sent.push({ id, message }), callback({ ok: true, installed: true, connected }))
    : original(id, message, callback);
  applyClick(render);
  await flush();
  assert.equal(connects(browser).length, 1);
  connected = false; // the student pressed Disconnect in the popup
  applyClick(render);
  await flush();
  assert.equal(connects(browser).length, 1, "no new connect after Disconnect");
});

test("Apply sends nothing when the status check fails or the extension stops answering", async (t) => {
  for (const [label, answerStatus] of [
    ["lastError", (callback) => { globalThis.chrome.runtime.lastError = { message: "no" }; callback(undefined); globalThis.chrome.runtime.lastError = undefined; }],
    ["throws", () => { throw new Error("Invalid extension id"); }],
    ["odd reply", (callback) => callback("connected")],
    ["uninstalled since the page loaded", (callback) => callback({ ok: true, installed: false, connected: true })],
  ]) {
    await t.test(label, async (st) => {
      const browser = installBrowser(st, { connected: true });
      const { render } = await mount();
      globalThis.chrome.runtime.sendMessage = (id, message, callback) => { browser.sent.push({ id, message }); return message.type === "interncalling:status" ? answerStatus(callback) : callback({ ok: true }); };
      applyClick(render);
      await flush();
      assert.deepEqual(connects(browser), []);
      assert.equal(text(status(render())), HINT);
    });
  }
  await t.test("silent (timeout)", async (st) => {
    const browser = installBrowser(st, { connected: true });
    const { render } = await mount();
    globalThis.chrome.runtime.sendMessage = (id, message) => { browser.sent.push({ id, message }); };
    st.mock.timers.enable({ apis: ["setTimeout"] });
    applyClick(render);
    st.mock.timers.tick(extension.STATUS_TIMEOUT_MS);
    await flush();
    assert.deepEqual(connects(browser), []);
  });
  await t.test("not installed: Apply has no handler at all", async (st) => {
    const browser = installBrowser(st, { mode: "missing" });
    const tree = (await mount()).render();
    assert.equal(tree.find((node) => node.props.onClickCapture), undefined);
    assert.deepEqual(browser.sent, []);
  });
});

test("Autofill while disconnected still connects: the click is the explicit connect", async (t) => {
  const browser = installBrowser(t, { connected: false });
  const { render } = await mount();
  button(render()).props.onClick();
  await flush();
  assert.equal(browser.opened.length, 1, "one tab");
  assert.deepEqual(connects(browser), [{ id: extension.EXTENSION_ID, message: { type: "interncalling:connect", accessToken: session.access_token } }]);
  assert.equal(text(status(render())), HINT);
});

test("Apply while disconnected never disturbs a pending Autofill, and a double Autofill click still gives one tab and one connect", async (t) => {
  const browser = installBrowser(t);
  const { render } = await mount();
  const held = heldConnects({ connected: false });
  const first = button(render());
  first.props.onClick();
  first.props.onClick();
  applyClick(render);
  await flush();
  assert.equal(browser.opened.length, 1);
  assert.equal(held.length, 1, "only the Autofill connect");
  assert.equal(text(status(render())), SENDING);
  held[0].answer({ ok: true });
  await flush();
  assert.equal(button(render()).props.disabled, false);
  assert.equal(text(status(render())), HINT);
});
