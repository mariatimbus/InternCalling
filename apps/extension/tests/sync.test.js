// Reading the student's details from InternCalling (src/sync.js). Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const sync = require("../src/sync.js");
const { PROFILE_KEYS } = require("../src/fields.js");

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const SITE = { origin: "https://interncalling.vercel.app", url: "https://interncalling.vercel.app/settings" };

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (exp, extra = {}) => `${b64url({ alg: "HS256" })}.${b64url({ sub: "u1", exp, ...extra })}.signature`;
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

const CV_ID = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
const PDF_BYTES = Buffer.from("%PDF-1.7\n% fake CV for tests\n%%EOF\n");
const RESUME = { id: CV_ID, revision: 2, fileName: "resume.pdf", sizeBytes: PDF_BYTES.length, contentType: "application/pdf", uploadedAt: "2026-12-10T09:00:00Z" };

function api({ status = 200, user = USER, profile = PROFILE, resume = null, file = PDF_BYTES, cvStatus = 200, fail = false } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (fail) throw new TypeError("network down");
    const path = new URL(url).pathname;
    if (path.startsWith("/api/v1/workspace/resume")) {
      const isFile = path.endsWith("/file");
      return {
        ok: cvStatus < 400,
        status: cvStatus,
        json: async () => resume,
        arrayBuffer: async () => (isFile ? Uint8Array.from(file).buffer : new ArrayBuffer(0)),
      };
    }
    const body = path.endsWith("/auth/me") ? user : profile;
    return { ok: status < 400, status, json: async () => body };
  };
  return { fetch, calls };
}

function deps(over = {}) {
  return { fetch: api().fetch, local: storage(), session: storage(), now: () => NOW, version: "0.3.0", ...over };
}

test("connect reads both endpoints with the token and saves the details", async () => {
  const server = api();
  const d = deps({ fetch: server.fetch });
  const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.deepEqual(reply, { ok: true, filled: 10, cv: false });
  assert.deepEqual(server.calls.map((c) => c.url), [
    "https://interncalling-api.vercel.app/api/v1/auth/me",
    "https://interncalling-api.vercel.app/api/v1/profile",
    "https://interncalling-api.vercel.app/api/v1/workspace/resume",
  ]);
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
    version: "0.3.0",
    connected: false,
    syncedAt: null,
  });
  await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  const reply = await sync.handleExternal({ type: "interncalling:status" }, SITE, d);
  assert.equal(reply.connected, true);
  assert.equal(reply.syncedAt, "2026-12-15T12:00:00.000Z");
});

test("sync keeps a detail typed in the popup that InternCalling does not have", async () => {
  const typed = { email: "old@example.invalid", linkedin: "https://linkedin.com/in/typed", github: " " };
  // A profile without these links: the typed ones are kept.
  const profile = { ...PROFILE, linkedin_url: null, github_url: null };
  const d = deps({ fetch: api({ profile }).fetch, local: storage({ profile: typed }) });
  const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.equal(reply.ok, true);
  const saved = d.local.data.profile;
  assert.equal(saved.email, "ana.pop@example.invalid"); // the site's value wins
  assert.equal(saved.linkedin, "https://linkedin.com/in/typed"); // the site has none: kept
  assert.ok(!saved.github.trim()); // nothing typed: nothing kept
});

test("links saved in the account metadata fill in what the profile does not have", async () => {
  const withLinks = token(NOW / 1000 + 3600, {
    user_metadata: {
      profile_linkedin_url: "https://www.linkedin.com/in/ana-from-metadata",
      profile_github_url: "https://github.com/ana-from-metadata",
    },
  });
  // Production before the release: the profile has no link columns at all.
  const { linkedin_url: _l, github_url: _g, ...profile } = PROFILE;
  const d = deps({ fetch: api({ profile }).fetch });
  assert.equal((await sync.handleExternal({ type: "interncalling:connect", accessToken: withLinks }, SITE, d)).ok, true);
  assert.equal(d.local.data.profile.linkedin, "https://www.linkedin.com/in/ana-from-metadata");
  assert.equal(d.local.data.profile.github, "https://github.com/ana-from-metadata");

  // After the release a link cleared on the profile (null) stays cleared.
  const cleared = deps({ fetch: api({ profile: { ...PROFILE, linkedin_url: null, github_url: null } }).fetch });
  await sync.handleExternal({ type: "interncalling:connect", accessToken: withLinks }, SITE, cleared);
  assert.equal(cleared.local.data.profile.linkedin, "");
  assert.equal(cleared.local.data.profile.github, "");

  // The profile's own link wins over the metadata.
  const both = deps();
  await sync.handleExternal({ type: "interncalling:connect", accessToken: withLinks }, SITE, both);
  assert.equal(both.local.data.profile.linkedin, PROFILE.linkedin_url);
});

test("only https links on LinkedIn and GitHub are taken from the metadata", () => {
  assert.equal(sync.linkOn("https://linkedin.com/in/a", "linkedin.com"), "https://linkedin.com/in/a");
  assert.equal(sync.linkOn(" https://ro.linkedin.com/in/a ", "linkedin.com"), "https://ro.linkedin.com/in/a");
  for (const bad of [
    "http://linkedin.com/in/a",
    "javascript:alert(1)//linkedin.com",
    "https://evil.example/linkedin.com",
    "https://linkedin.com.evil.example/in/a",
    "https://user:pw@linkedin.com/in/a",
    `https://linkedin.com/in/${"a".repeat(260)}`,
    42,
    undefined,
  ]) {
    assert.equal(sync.linkOn(bad, "linkedin.com"), "", String(bad));
  }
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
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:sync" }, d), { ok: true, filled: 10, cv: false });
  assert.equal(server.calls.length, 3);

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
function pausedApi(options) {
  const waiting = [];
  const { fetch } = api(options);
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

test("sync downloads the active profile CV and names it after the student", async () => {
  const server = api({ resume: RESUME });
  const d = deps({ fetch: server.fetch });
  const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.deepEqual(reply, { ok: true, filled: 10, cv: true });
  const last = server.calls.at(-1);
  assert.equal(last.url, `https://interncalling-api.vercel.app/api/v1/workspace/resume/${CV_ID}/file?revision=2`);
  assert.equal(last.init.headers.Authorization, `Bearer ${VALID}`);
  assert.equal(last.init.credentials, "omit");
  assert.deepEqual(d.local.data.cv, {
    name: "Ana_Maria_Pop_CV.pdf",
    type: "application/pdf",
    size: PDF_BYTES.length,
    data: PDF_BYTES.toString("base64"),
    uploadedAt: "2026-12-10T09:00:00Z",
  });
});

test("a CV that is not a small PDF is never saved, and the details still sync", async () => {
  for (const [resume, file] of [
    [{ ...RESUME, contentType: "application/msword" }, PDF_BYTES],
    [{ ...RESUME, sizeBytes: sync.MAX_CV_BYTES + 1 }, PDF_BYTES],
    [{ ...RESUME, id: "../../auth/me" }, PDF_BYTES],
    [{ ...RESUME, revision: "2" }, PDF_BYTES],
    [RESUME, Buffer.from("<html>not a pdf</html>")],
    [RESUME, Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(sync.MAX_CV_BYTES)])],
  ]) {
    const server = api({ resume, file });
    const d = deps({ fetch: server.fetch });
    const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
    assert.deepEqual(reply, { ok: true, filled: 10, cv: false });
    assert.equal(d.local.data.cv, undefined);
    assert.equal(d.local.data.profile.email, "ana.pop@example.invalid");
    // The traversal id never reaches a file URL.
    assert.ok(server.calls.every((c) => !c.url.includes("..")));
  }
});

test("a CV that cannot be read keeps the last one; no CV on the profile removes it", async () => {
  const saved = { name: "Old_CV.pdf", type: "application/pdf", size: 9, data: "JVBERi0xLjQ=", uploadedAt: null };
  const failing = deps({ fetch: api({ resume: RESUME, cvStatus: 500 }).fetch, local: storage({ cv: saved, account: "u1" }) });
  assert.equal((await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, failing)).cv, false);
  assert.deepEqual(failing.local.data.cv, saved);

  const none = deps({ fetch: api({ resume: null }).fetch, local: storage({ cv: saved }) });
  await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, none);
  assert.equal(none.local.data.cv, undefined);
});

test("disconnect deletes the synced CV too", async () => {
  const d = deps({ fetch: api({ resume: RESUME }).fetch });
  await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.ok(d.local.data.cv);
  await sync.handleExternal({ type: "interncalling:disconnect" }, SITE, d);
  assert.deepEqual(d.local.data, {});
});

test("CV file names keep to safe characters", () => {
  assert.equal(sync.cvFileName({ firstName: "Ștefan", lastName: "Mărgărit-Pop" }), "Stefan_Margarit-Pop_CV.pdf");
  assert.equal(sync.cvFileName({ firstName: "../../x", lastName: "" }), "x_CV.pdf");
  assert.equal(sync.cvFileName({ firstName: "", lastName: "" }), "CV.pdf");
});

test("a CV too big for the browser's storage still saves the details", async () => {
  const local = storage();
  const set = local.set;
  local.set = async (values) => {
    if ("cv" in values) throw new Error("QUOTA_BYTES quota exceeded");
    return set(values);
  };
  const d = deps({ fetch: api({ resume: RESUME }).fetch, local });
  const reply = await sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  assert.deepEqual(reply, { ok: true, filled: 10, cv: false });
  assert.equal(local.data.profile.email, "ana.pop@example.invalid");
  assert.equal(local.data.cv, undefined);
});

test("Disconnect while the CV is downloading: neither the CV nor the details are saved", async () => {
  const server = pausedApi({ resume: RESUME });
  const connected = { profile: { email: "x@example.invalid" }, profileSource: "interncalling", cv: { name: "Old_CV.pdf" } };
  const d = deps({ fetch: server.fetch, local: storage(connected) });
  const connecting = sync.handleExternal({ type: "interncalling:connect", accessToken: VALID }, SITE, d);
  // Let /auth/me, /profile and the CV metadata through; stop at the CV file itself.
  for (let i = 0; i < 3; i++) {
    await tick();
    server.waiting.shift()();
  }
  await tick();
  assert.equal(server.waiting.length, 1); // paused on the CV file
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:disconnect" }, d), { ok: true });
  await server.releaseAll();
  assert.deepEqual(await connecting, { ok: false, error: "cancelled" });
  assert.deepEqual(d.local.data, {}, "details or CV written back after Disconnect");
  assert.deepEqual(d.session.data, {}, "token written back after Disconnect");
});

const connect = (d, accessToken = VALID) =>
  sync.handleExternal({ type: "interncalling:connect", accessToken }, SITE, d);

test("a link cleared on the site stays cleared after the next sync", async () => {
  // Review on #235: sync -> clear in the API -> sync must not bring the old link back.
  const d = deps();
  await connect(d);
  assert.equal(d.local.data.profile.linkedin, PROFILE.linkedin_url);
  d.fetch = api({ profile: { ...PROFILE, linkedin_url: null, github_url: "" } }).fetch;
  assert.equal((await connect(d)).ok, true);
  assert.equal(d.local.data.profile.linkedin, "");
  assert.equal(d.local.data.profile.github, "");
});

test("saving the popup without changes does not turn synced values into typed ones", async () => {
  const d = deps();
  await connect(d);
  const shown = { ...d.local.data.profile }; // what the popup form shows and sends back
  assert.deepEqual(await sync.handleInternal({ type: "interncalling:save", profile: shown }, d), { ok: true });
  assert.deepEqual(d.local.data.typed, {});
  d.fetch = api({ profile: { ...PROFILE, linkedin_url: null } }).fetch;
  await connect(d);
  assert.equal(d.local.data.profile.linkedin, "");
});

test("a link typed in the popup stays until the site has one, then the site decides", async () => {
  const typedLink = "https://linkedin.com/in/typed-by-hand";
  const d = deps({ fetch: api({ profile: { ...PROFILE, linkedin_url: null } }).fetch });
  await connect(d);
  const edited = { ...d.local.data.profile, linkedin: typedLink };
  await sync.handleInternal({ type: "interncalling:save", profile: edited }, d);
  assert.deepEqual(d.local.data.typed, { linkedin: typedLink });

  await connect(d); // the site still has none: the typed link is kept
  assert.equal(d.local.data.profile.linkedin, typedLink);

  d.fetch = api().fetch; // the site now has one: it wins and the typed one is dropped
  await connect(d);
  assert.equal(d.local.data.profile.linkedin, PROFILE.linkedin_url);
  assert.deepEqual(d.local.data.typed, {});

  d.fetch = api({ profile: { ...PROFILE, linkedin_url: null } }).fetch; // cleared on the site
  await connect(d);
  assert.equal(d.local.data.profile.linkedin, "");
});

test("another account never gets the previous student's CV or typed details", async () => {
  const saved = { name: "Old_CV.pdf", type: "application/pdf", size: 9, data: "JVBERi0xLjQ=", uploadedAt: null };
  const other = { ...USER, id: "u2", email: "bob@example.invalid", full_name: "Bob Ionescu" };
  const d = deps({
    fetch: api({ user: other, profile: { ...PROFILE, linkedin_url: null }, resume: RESUME, cvStatus: 500 }).fetch,
    local: storage({
      cv: saved,
      account: "u1",
      profileSource: "interncalling",
      typed: { linkedin: "https://linkedin.com/in/ana-typed" },
    }),
  });
  const reply = await connect(d);
  assert.equal(reply.ok, true);
  assert.equal(reply.cv, false);
  assert.equal(d.local.data.cv, undefined); // the CV endpoint failed: nothing of Ana's stays
  assert.equal(d.local.data.account, "u2");
  assert.equal(d.local.data.profile.email, "bob@example.invalid");
  assert.equal(d.local.data.profile.linkedin, "");
});

test("details typed before the first connect are kept as typed", async () => {
  const d = deps({
    fetch: api({ profile: { ...PROFILE, phone: null } }).fetch,
    local: storage({ profile: { email: "ana.pop@example.invalid", phone: "+40 711 111 111" } }),
  });
  await connect(d);
  assert.equal(d.local.data.profile.phone, "+40 711 111 111");
  assert.deepEqual(d.local.data.typed, { phone: "+40 711 111 111" });
});

test("Disconnect and Delete remove what a sync remembers about the account", async () => {
  for (const type of ["interncalling:disconnect", "interncalling:erase"]) {
    const d = deps();
    await connect(d);
    await sync.handleInternal({ type }, d);
    assert.deepEqual(d.local.data, {}, type);
  }
});
