// The popup's own buttons (src/popup.js), run against the real sync module with a
// paused fetch. Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const sync = require("../src/sync.js");
const fields = require("../src/fields.js");

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const SITE = { origin: "https://interncalling.vercel.app", url: "https://interncalling.vercel.app/settings" };
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const VALID = `${b64url({ alg: "HS256" })}.${b64url({ sub: "u1", exp: NOW / 1000 + 3600 })}.signature`;
const USER = { id: "u1", email: "ana.pop@example.invalid", full_name: "Ana Maria Pop", is_active: true };
const PROFILE = { full_name: "Ana Maria Pop", location: "Bucharest, Romania" };
const POPUP = fs.readFileSync(path.join(__dirname, "../src/popup.js"), "utf8");

function storage(initial = {}) {
  const data = { ...initial };
  const keys = (k) => (Array.isArray(k) ? k : [k]);
  return {
    data,
    async get(k) {
      return Object.fromEntries(keys(k).filter((key) => key in data).map((key) => [key, data[key]]));
    },
    async set(values) {
      Object.assign(data, values);
    },
    async remove(k) {
      for (const key of keys(k)) delete data[key];
    },
  };
}

// Every request waits until the test releases it.
function pausedFetch() {
  const waiting = [];
  const fetch = (url) =>
    new Promise((resolve) =>
      waiting.push(() =>
        resolve({ ok: true, status: 200, json: async () => (url.endsWith("/auth/me") ? USER : PROFILE) })
      )
    );
  return { waiting, fetch };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

async function releaseAll(waiting) {
  await tick();
  while (waiting.length) {
    waiting.shift()();
    await tick();
  }
}

/** Load popup.js with a minimal page; chrome.runtime.sendMessage reaches the real handler. */
function openPopup(deps) {
  const listeners = {};
  const element = (id) => ({
    id,
    hidden: false,
    textContent: "",
    addEventListener: (type, handler) => {
      listeners[`${id}:${type}`] = handler;
    },
  });
  const form = element("profile");
  form.elements = Object.fromEntries(
    fields.PROFILE_KEYS.map((key) => [key, { value: "", checkValidity: () => true, focus() {} }])
  );
  const page = { profile: form };
  const document = { getElementById: (id) => (page[id] ||= element(id)) };
  const chrome = {
    storage: { local: deps.local, session: deps.session },
    runtime: { sendMessage: (message) => sync.handleInternal(message, deps) },
  };
  vm.runInNewContext(POPUP, { document, chrome, globalThis: { InternCallingFields: fields }, Date });
  return {
    click: (id) => listeners[`${id}:click`](),
    submit: () => listeners["profile:submit"]({ preventDefault() {} }),
    page,
  };
}

test("Delete my details in the popup cancels a connect still in flight", async () => {
  const server = pausedFetch();
  const deps = {
    fetch: server.fetch,
    local: storage({
      profile: { email: "typed@example.invalid", linkedin: "https://linkedin.com/in/typed" },
      cv: { name: "Ana_Pop_CV.pdf", type: "application/pdf", size: 10, data: "JVBERi0=" },
    }),
    session: storage(),
    now: () => NOW,
    version: "0.2.0",
  };
  const popup = openPopup(deps);
  const connecting = sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, deps);
  await tick();
  assert.equal(server.waiting.length, 1); // the connect is paused on its first request

  await popup.click("clear");
  assert.equal(popup.page.status.textContent, "Your details were deleted from this browser.");
  await releaseAll(server.waiting);

  assert.deepEqual(await connecting, { ok: false, error: "cancelled" });
  assert.deepEqual(deps.local.data, {}, "details written back after Delete");
  assert.deepEqual(deps.session.data, {}, "token written back after Delete");
});

test("only the popup can erase: a web page cannot", async () => {
  const deps = { local: storage({ profile: { email: "typed@example.invalid" } }), session: storage() };
  const reply = await sync.handleExternal({ type: "interncalling:erase" }, SITE, deps);
  assert.deepEqual(reply, { ok: false, error: "bad_request" });
  assert.equal(deps.local.data.profile.email, "typed@example.invalid");
});

test("Save in the popup wins over a connect still in flight", async () => {
  const server = pausedFetch();
  const deps = { fetch: server.fetch, local: storage(), session: storage(), now: () => NOW, version: "0.2.0" };
  const popup = openPopup(deps);
  const connecting = sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, deps);
  await tick();
  popup.page.profile.elements.email.value = " edited@example.invalid ";
  popup.page.profile.elements.phone.value = "+40 711 111 111";
  await popup.submit();
  assert.equal(popup.page.status.textContent, "Saved.");
  await releaseAll(server.waiting);
  assert.deepEqual(await connecting, { ok: false, error: "cancelled" });
  assert.equal(deps.local.data.profile.email, "edited@example.invalid");
  assert.equal(deps.local.data.profile.phone, "+40 711 111 111");
  assert.equal(deps.session.data.token, undefined);
});

test("save keeps only known details, as text, and needs an email", async () => {
  const deps = { local: storage(), session: storage() };
  const reply = await sync.handleInternal(
    { type: "interncalling:save", profile: { email: "a@example.invalid", phone: 42, extra: "x" } },
    deps
  );
  assert.deepEqual(reply, { ok: true });
  assert.equal(deps.local.data.profile.phone, "");
  assert.equal("extra" in deps.local.data.profile, false);
  for (const profile of [null, "x", { phone: "+40" }]) {
    assert.deepEqual(await sync.handleInternal({ type: "interncalling:save", profile }, deps), {
      ok: false,
      error: "bad_request",
    });
  }
  assert.deepEqual(await sync.handleExternal({ type: "interncalling:save", profile: {} }, SITE, deps), {
    ok: false,
    error: "bad_request",
  });
});
