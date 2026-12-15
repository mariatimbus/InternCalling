// Reading the student's details from InternCalling (src/sync.js). Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const sync = require("../src/sync.js");
const { PROFILE_KEYS } = require("../src/fields.js");

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const SITE = { origin: "https://interncalling.vercel.app", url: "https://interncalling.vercel.app/settings" };

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (exp) => `${b64url({ alg: "HS256" })}.${b64url({ sub: "u1", exp })}.signature`;
const VALID = token(NOW / 1000 + 3600);
const EXPIRED = token(NOW / 1000 - 1);

const USER = { id: "u1", email: "ana.pop@example.invalid", full_name: "Ana Maria Pop", is_active: true };
const PROFILE = {
  full_name: "Ana Maria Pop",
  phone: "+40 700 000 000",
  location: "Bucharest, Romania",
  linkedin_url: "https://www.linkedin.com/in/ana-pop-example",
  github_url: "https://github.com/ana-pop-example",
  website_url: null,
  university: "University of Bucharest",
  field_of_study: "Computer Science",
  graduation_year: 2027,
};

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

function api({ status = 200, user = USER, profile = PROFILE, fail = false } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (fail) throw new TypeError("network down");
    const body = url.endsWith("/auth/me") ? user : profile;
    return { ok: status < 400, status, json: async () => body };
  };
  return { fetch, calls };
}

function deps(over = {}) {
  return { fetch: api().fetch, local: storage(), session: storage(), now: () => NOW, version: "0.2.0", ...over };
}

test("connect reads both endpoints with the token and saves the details", async () => {
  const server = api();
  const d = deps({ fetch: server.fetch });
  const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.deepEqual(reply, { ok: true, filled: 10 });
  assert.deepEqual(
    server.calls.map((c) => c.url),
    ["https://interncalling-api.vercel.app/api/v1/auth/me", "https://interncalling-api.vercel.app/api/v1/profile"]
  );
  for (const { init } of server.calls) {
    assert.equal(init.method, "GET");
    assert.equal(init.headers.Authorization, `Bearer ${VALID}`);
    assert.equal(init.credentials, "omit");
  }
  assert.deepEqual(d.local.data.profile, {
    firstName: "Ana",
    lastName: "Maria Pop",
    email: "ana.pop@example.invalid",
    phone: "+40 700 000 000",
    location: "Bucharest, Romania",
    linkedin: "https://www.linkedin.com/in/ana-pop-example",
    github: "https://github.com/ana-pop-example",
    website: "",
    university: "University of Bucharest",
    degree: "Computer Science",
    graduation: "2027",
  });
  assert.equal(d.local.data.profileSource, "interncalling");
  assert.equal(d.local.data.syncedAt, "2026-12-15T12:00:00.000Z");
});

test("the token is kept only in session storage and never returned", async () => {
  const d = deps();
  const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.equal(d.session.data.token, VALID);
  assert.ok(!JSON.stringify(d.local.data).includes(VALID), "token written to local storage");
  assert.ok(!JSON.stringify(reply).includes(VALID), "token in the reply");
  const status = await sync.handleExternal({ type: "interncalling:status" }, SITE, d);
  assert.ok(!JSON.stringify(status).includes(VALID), "token in the status reply");
});

test("only the InternCalling site may talk to the extension", async () => {
  for (const sender of [
    { origin: "https://evil.example.com", url: "https://evil.example.com/" },
    { origin: "http://interncalling.vercel.app", url: "http://interncalling.vercel.app/" },
    { origin: "https://interncalling.vercel.app.evil.example", url: "https://interncalling.vercel.app.evil.example/" },
    { url: "not a url" },
    {},
  ]) {
    const server = api();
    const d = deps({ fetch: server.fetch, local: storage({ profile: { email: "x" }, profileSource: "interncalling" }) });
    for (const type of ["interncalling:connect", "interncalling:status", "interncalling:disconnect"]) {
      const reply = await sync.handleExternal({ type, accessToken: VALID }, sender, d);
      assert.deepEqual(reply, { ok: false, error: "forbidden" }, `${type} from ${sender.origin}`);
    }
    assert.equal(server.calls.length, 0);
    assert.equal(d.local.data.profileSource, "interncalling", "a foreign page disconnected the student");
  }
  // The site URL is used when Chrome gives no origin.
  const reply = await sync.handleExternal({ type: "interncalling:status" }, { url: SITE.url }, deps());
  assert.equal(reply.ok, true);
});

test("a malformed or expired token is refused before any request", async () => {
  for (const [accessToken, error] of [
    [undefined, "bad_request"],
    ["", "bad_request"],
    ["not-a-jwt", "bad_request"],
    [`${b64url({})}.${b64url({ sub: "u1" })}.sig`, "bad_request"], // no exp
    ["a.b.c".repeat(3000), "bad_request"],
    [EXPIRED, "expired"],
    [token(NOW / 1000 + 10), "expired"], // expires within the safety margin
  ]) {
    const server = api();
    const d = deps({ fetch: server.fetch });
    const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken }, SITE, d);
    assert.deepEqual(reply, { ok: false, error }, String(accessToken).slice(0, 30));
    assert.equal(server.calls.length, 0);
    assert.deepEqual(d.local.data, {});
    assert.deepEqual(d.session.data, {});
  }
});

test("a rejected or unreachable API saves nothing", async () => {
  for (const [server, error] of [
    [api({ status: 401 }), "unauthorized"],
    [api({ status: 403 }), "unauthorized"],
    [api({ status: 500 }), "unavailable"],
    [api({ fail: true }), "unavailable"],
    [api({ user: { email: "" } }), "unavailable"],
  ]) {
    const d = deps({ fetch: server.fetch });
    const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
    assert.deepEqual(reply, { ok: false, error });
    assert.deepEqual(d.local.data, {});
    assert.deepEqual(d.session.data, {});
  }
});

test("status tells the site whether the extension is connected", async () => {
  const d = deps();
  assert.deepEqual(await sync.handleExternal({ type: "interncalling:status" }, SITE, d), {
    ok: true,
    installed: true,
    version: "0.2.0",
    connected: false,
    syncedAt: null,
  });
  await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  const reply = await sync.handleExternal({ type: "interncalling:status" }, SITE, d);
  assert.equal(reply.connected, true);
  assert.equal(reply.syncedAt, "2026-12-15T12:00:00.000Z");
});

test("disconnect forgets the token and the synced details, not details typed by hand", async () => {
  const d = deps();
  await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.deepEqual(await sync.handleExternal({ type: "interncalling:disconnect" }, SITE, d), { ok: true });
  assert.deepEqual(d.local.data, {});
  assert.deepEqual(d.session.data, {});

  const typed = deps({ local: storage({ profile: { email: "typed@example.invalid" } }) });
  await sync.handleInternal({ type: "interncalling:disconnect" }, typed);
  assert.equal(typed.local.data.profile.email, "typed@example.invalid");
});

test("the popup syncs again with the session token while it lasts", async () => {
  const server = api();
  const d = deps({ fetch: server.fetch, session: storage({ token: VALID }) });
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:sync" }, d), { ok: true, filled: 10 });
  assert.equal(server.calls.length, 2);

  const none = deps();
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:sync" }, none), { ok: false, error: "expired" });
  const old = deps({ session: storage({ token: EXPIRED }) });
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:sync" }, old), { ok: false, error: "expired" });
});

test("unknown messages are refused", async () => {
  assert.deepEqual(await sync.handleExternal({ type: "interncalling:sync" }, SITE, deps()), {
    ok: false,
    error: "bad_request",
  });
  assert.deepEqual(await sync.handleExternal(null, SITE, deps()), { ok: false, error: "bad_request" });
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:connect" }, deps()), {
    ok: false,
    error: "bad_request",
  });
});

test("names and API fields map onto every field the fill button knows", () => {
  assert.deepEqual(sync.splitName("  Dalia-Teodora   Petrovici "), { firstName: "Dalia-Teodora", lastName: "Petrovici" });
  assert.deepEqual(sync.splitName("Ana"), { firstName: "Ana", lastName: "" });
  assert.deepEqual(sync.splitName(""), { firstName: "", lastName: "" });
  assert.deepEqual(Object.keys(sync.profileFromApi(USER, PROFILE)).sort(), [...PROFILE_KEYS].sort());
  // The name on the profile is used when the account has none.
  assert.equal(sync.profileFromApi({ email: "a@example.invalid" }, { full_name: "Ana Pop" }).lastName, "Pop");
  assert.equal(sync.tokenExpiry(VALID), NOW / 1000 + 3600);
  assert.equal(sync.tokenExpiry("x.y.z"), null);
});

// A fetch that waits until the test releases it, to interleave a sync with other messages.
function pausedApi() {
  const waiting = [];
  const { fetch } = api();
  return {
    waiting,
    fetch: (url, init) => new Promise((resolve) => waiting.push(() => resolve(fetch(url, init)))),
    releaseAll: async () => {
      while (waiting.length) {
        waiting.shift()();
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a sync still in flight saves nothing once Disconnect has answered", async () => {
  for (const disconnect of [
    (d) => sync.handleInternal({ type: "interncalling:disconnect" }, d),
    (d) => sync.handleExternal({ type: "interncalling:disconnect" }, SITE, d),
  ]) {
    const server = pausedApi();
    const d = deps({ fetch: server.fetch });
    const connecting = sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
    await tick();
    assert.equal(server.waiting.length, 1); // paused on the first request
    assert.deepEqual(await disconnect(d), { ok: true });
    await server.releaseAll();
    assert.deepEqual(await connecting, { ok: false, error: "cancelled" });
    assert.deepEqual(d.local.data, {}, "details restored after Disconnect");
    assert.deepEqual(d.session.data, {}, "token restored after Disconnect");
  }
});

test("an older connection finishing last does not replace a newer one", async () => {
  const OTHER = token(NOW / 1000 + 7200);
  const server = pausedApi();
  const d = deps({ fetch: server.fetch });
  const older = sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  await tick();
  const newer = sync.handleExternal({ type: "interncalling:connect", accessToken: OTHER }, SITE, d);
  await tick();
  // Release the newer connection's requests first, then the older one's.
  const [olderFirst, newerFirst] = server.waiting.splice(0, 2);
  newerFirst();
  await tick();
  await server.releaseAll();
  assert.equal((await newer).ok, true);
  assert.equal(d.session.data.token, OTHER);
  olderFirst();
  await tick();
  await server.releaseAll();
  assert.deepEqual(await older, { ok: false, error: "cancelled" });
  assert.equal(d.session.data.token, OTHER);
});
