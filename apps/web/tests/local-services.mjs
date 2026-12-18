/** Isolated protocol doubles. Run only on loopback; never import into application code. */
import http from "node:http";
import { randomUUID, createHash, createHmac } from "node:crypto";

const users = new Map(), tokens = new Map(), refreshTokens = new Map(), codes = new Map();
const events = [];
let mode = {};
const blank = (id) => ({ id: `profile-${id}`, user_id: id, headline: null, bio: null, resume_url: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), degree_level: null, university: null, field_of_study: null, graduation_year: null, location: null });
function userBody(user) { return { id: user.id, aud: "authenticated", role: "authenticated", email: user.email, email_confirmed_at: new Date().toISOString(), phone: "", app_metadata: { provider: user.provider ?? "email", providers: [user.provider ?? "email"] }, user_metadata: {}, identities: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; }
function session(user, lifetime = 3600) {
  const expires = Math.floor(Date.now() / 1000) + lifetime;
  // Unsigned JWT-shaped strings exist only inside this local protocol double. The real app uses the Supabase SDK.
  let token = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: expires, role: "authenticated" })).toString("base64url")}.${randomUUID()}`;
  if (process.env.E2E_SIGNED_AUTH === "1") {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: expires,
      iss: "http://127.0.0.1:8300/auth/v1", email: user.email, role: "authenticated" })).toString("base64url");
    // Synthetic signing key shared only with e2e-api.py; never a hosted credential.
    token = `${header}.${payload}.${createHmac("sha256", "local-e2e-fixture-signing-key-only-0000").update(`${header}.${payload}`).digest("base64url")}`;
  }
  const refresh = randomUUID(); tokens.set(token, user); refreshTokens.set(refresh, user);
  return { access_token: token, token_type: "bearer", expires_in: lifetime, expires_at: expires, refresh_token: refresh, user: userBody(user) };
}
const skillList = ["python", "typescript", "react", "sql"].map((name, index) => ({ id: `skill-${index}`, name }));
const posting = (id, title, organization, extra = {}) => ({ id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`, title, organization, opportunity_type: "internship", description: "A local integration test opportunity. Build useful tools with a small engineering team.", location: "Berlin, Germany", country: "DE", city: "Berlin", is_remote: false, source: "local-test", url: "https://example.test/internship", deadline: "2027-01-01", posted_at: "2026-11-01", is_active: true, skills: [], ...extra });
// Three Local Test Company roles (scores 84, 72, 65; one without a deadline), then twelve Second Test Company roles so
// Jobs needs a second page (12 a page) and loads it on scroll. The last one is not_eligible: hidden unless include_ineligible.
const jobs = [
  ...["Frontend Engineering Intern", "Data Engineering Intern", "Software Engineering Intern"].map((title, index) => posting(index, title, "Local Test Company", { deadline: index === 1 ? null : "2027-01-01", skills: skillList.slice(index, index + 2), score: [84, 72, 65][index], eligibility: "possibly_eligible" })),
  ...Array.from({ length: 12 }, (_, index) => posting(index + 3, `Platform Intern ${index + 1}`, "Second Test Company", { deadline: null, posted_at: "2026-10-15", score: 60 - index * 3, eligibility: index === 11 ? "not_eligible" : "review" })),
];
/** The public posting (no match fields), as the catalog sends it. */
const publicJob = (job) => { const copy = { ...job }; delete copy.score; delete copy.eligibility; return copy; };
function page(url, items) { const size = Math.min(100, Number(url.searchParams.get("page_size") ?? 12) || 12), number = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1); return { items: items.slice((number - 1) * size, number * size), page: number, page_size: size, total: items.length }; }
function searched(url) { const search = (url.searchParams.get("search") ?? "").toLowerCase(), type = url.searchParams.get("opportunity_type"), country = url.searchParams.get("country"), organization = (url.searchParams.get("organization") ?? "").trim().toLowerCase(); return jobs.filter((job) => (!search || `${job.title} ${job.organization}`.toLowerCase().includes(search)) && (!organization || job.organization.trim().toLowerCase() === organization) && (!type || job.opportunity_type === type) && (!country || job.country === country) && (url.searchParams.get("remote") !== "true" || job.is_remote)); }
/** GET /opportunities/organizations: one summary per employer, the most roles first, as the real API groups them. */
function organizations() {
  const groups = new Map();
  for (const job of jobs) { const key = job.organization.trim().toLowerCase(); groups.set(key, [...(groups.get(key) ?? []), job]); }
  const distinct = (values) => [...new Set(values.filter(Boolean))].sort();
  return [...groups.values()].map((items) => ({ name: items[0].organization, roles: items.length, countries: distinct(items.map((job) => job.country)), cities: distinct(items.map((job) => job.city)), latest_posted_at: items.map((job) => job.posted_at).sort().at(-1) ?? null, company_domain: null }))
    .sort((a, b) => b.roles - a.roles || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}
async function body(request) { let value = ""; for await (const chunk of request) value += chunk; return value ? JSON.parse(value) : {}; }
function reply(response, status, value) { response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); response.end(JSON.stringify(value)); }
const error = (response, status, code) => reply(response, status, { code, error_code: code, msg: code, error: { code, message: code, details: [] } });

async function handler(request, response) {
  const origin = request.headers.origin;
  if (origin === "http://127.0.0.1:3102") { response.setHeader("Access-Control-Allow-Origin", origin); response.setHeader("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, x-supabase-api-version"); response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS"); }
  if (request.method === "OPTIONS") { response.writeHead(204); response.end(); return; }
  const url = new URL(request.url, "http://127.0.0.1");
  const input = ["POST", "PATCH", "PUT"].includes(request.method) ? await body(request) : {};
  if (url.pathname === "/auth/v1/settings") {
    if (mode.authOffline) return error(response, 503, "unexpected_failure");
    reply(response, 200, { external: { email: true, google: !!mode.googleEnabled, apple: !!mode.appleEnabled, linkedin_oidc: !!mode.linkedinEnabled }, disable_signup: false }); return;
  }
  if (url.pathname === "/auth/v1/authorize") {
    const provider = url.searchParams.get("provider");
    const enabled = { google: mode.googleEnabled, apple: mode.appleEnabled, linkedin_oidc: mode.linkedinEnabled };
    if (!enabled[provider]) return error(response, 400, "provider_disabled");
    const callback = new URL(url.searchParams.get("redirect_to"));
    const pkce = url.searchParams.get("code_challenge_method") === "s256" && !!url.searchParams.get("code_challenge");
    if (callback.origin !== "http://127.0.0.1:3102" || callback.pathname !== "/auth/callback" || !pkce) return error(response, 400, "invalid_oauth_request");
    events.push({ type: `${provider}-oauth`, pkce, prompt: url.searchParams.get("prompt") });
    if (mode.googleDeny || mode.deniedProvider === provider) {
      callback.searchParams.set("error", "access_denied"); callback.searchParams.set("error_description", "upstream-detail-must-not-be-displayed");
    } else {
      const email = `${provider}-only@example.test`;
      let user = users.get(email);
      if (!user) { user = { id: randomUUID(), email, provider, skills: [] }; user.profile = blank(user.id); users.set(email, user); }
      const code = randomUUID(); codes.set(code, { user, challenge: url.searchParams.get("code_challenge") }); callback.searchParams.set("code", code);
    }
    response.writeHead(302, { Location: callback.href, "Cache-Control": "no-store" }); response.end(); return;
  }
  if (url.pathname === "/__test") {
    if (request.method === "POST") {
      mode = { ...mode, ...input };
      if (input.reset) { users.clear(); tokens.clear(); refreshTokens.clear(); codes.clear(); events.length = 0; skillList.splice(4); mode = {}; }
      if (input.seed) {
        const user = { id: randomUUID(), email: input.seed.email, passwordHash: createHash("sha256").update(input.seed.password).digest("hex"), skills: (input.seed.skills ?? []).map((name, index) => ({ id: `seed-skill-${index}`, name })), profile: null };
        user.profile = input.seed.completed ? { ...blank(user.id), degree_level: "master", university: "Second Test University", field_of_study: "Mathematics", graduation_year: 2026, location: "Paris, France" } : blank(user.id);
        users.set(user.email, user);
      }
    }
    reply(response, 200, { events, profiles: [...users.values()].map(({ profile, skills }) => ({ profile, skills })), confirmationCode: [...codes.keys()].at(-1) ?? null }); return;
  }
  if (url.pathname === "/auth/v1/signup") {
    if (mode.authOffline) return error(response, 503, "unexpected_failure");
    if (mode.emailRateLimit) return error(response, 429, "over_email_send_rate_limit");
    if (users.has(input.email)) return error(response, 422, "user_already_exists");
    const user = { id: randomUUID(), email: input.email, passwordHash: createHash("sha256").update(input.password).digest("hex"), skills: [], profile: null };
    user.profile = blank(user.id); users.set(user.email, user);
    if (mode.confirmEmail) { const code = randomUUID(); codes.set(code, { user, challenge: input.code_challenge }); reply(response, 200, userBody(user)); }
    else reply(response, 200, session(user));
    return;
  }
  if (url.pathname === "/auth/v1/token") {
    if (mode.authOffline) return error(response, 503, "unexpected_failure");
    if (mode.rateLimit) return error(response, 429, "over_request_rate_limit");
    const grant = url.searchParams.get("grant_type");
    if (grant === "refresh_token") {
      const user = refreshTokens.get(input.refresh_token);
      if (!user) return error(response, 400, "refresh_token_not_found");
      events.push({ type: "refresh", user: user.id }); reply(response, 200, session(user)); return;
    }
    if (grant === "pkce") {
      const code = codes.get(input.auth_code);
      if (!code || createHash("sha256").update(input.code_verifier).digest("base64url") !== code.challenge) return error(response, 400, "bad_code_verifier");
      codes.delete(input.auth_code); reply(response, 200, session(code.user)); return;
    }
    const user = users.get(input.email);
    if (!user || user.passwordHash !== createHash("sha256").update(input.password).digest("hex")) return error(response, 400, "invalid_credentials");
    reply(response, 200, session(user, mode.shortSession ? 30 : 3600)); return;
  }
  const user = tokens.get(request.headers.authorization?.replace(/^Bearer /, ""));
  if (url.pathname === "/auth/v1/user") {
    if (mode.authOffline) return error(response, 503, "unexpected_failure");
    if (!user || mode.revoked) return error(response, 401, "bad_jwt");
    reply(response, 200, userBody(user)); return;
  }
  if (url.pathname === "/auth/v1/logout") { if (user) for (const [token, owner] of tokens) if (owner === user) tokens.delete(token); reply(response, 200, {}); return; }
  // The public catalog answers without a session, as the real API does (Explore, Companies, the landing page).
  if (request.method === "GET" && /^\/api\/v1\/opportunities(\/counts|\/organizations|\/[0-9a-f-]{36})?$/.test(url.pathname)) {
    if (mode.apiOffline) return error(response, 503, "unavailable");
    if (url.pathname === "/api/v1/opportunities") { reply(response, 200, page(url, searched(url).map(publicJob))); return; }
    if (url.pathname.endsWith("/counts")) { reply(response, 200, { types: { internship: jobs.length }, countries: { DE: jobs.length }, remote: 0 }); return; }
    if (url.pathname.endsWith("/organizations")) { reply(response, 200, organizations()); return; }
    const job = jobs.find((item) => item.id === url.pathname.split("/").at(-1));
    if (!job) return error(response, 404, "not_found");
    reply(response, 200, publicJob(job)); return;
  }
  if (!user) return error(response, 401, "unauthorized");
  events.push({ type: request.method, path: url.pathname, user: user.id });
  if (mode.apiOffline) return error(response, 503, "unavailable");
  if (url.pathname === "/api/v1/profile") {
    if (request.method === "PATCH") { events.push({ type: "profile-patch", fields: Object.keys(input), body: input }); if (mode.profileDelay) await new Promise((resolve) => setTimeout(resolve, 700)); if (mode.failProfile) return error(response, 503, "unavailable"); user.profile = { ...user.profile, ...input, updated_at: new Date().toISOString() }; }
    reply(response, 200, mode.wrongOwner ? { ...user.profile, user_id: "other-user" } : user.profile); return;
  }
  if (url.pathname === "/api/v1/profile/skills" || url.pathname.startsWith("/api/v1/profile/skills/")) {
    if (request.method === "GET" && mode.skillsReadOffline) return error(response, 503, "unavailable");
    if (["POST", "PUT", "DELETE"].includes(request.method)) {
      events.push({ type: "skill-mutation", method: request.method, path: url.pathname, body: input });
      if (mode.skillsDelay) await new Promise((resolve) => setTimeout(resolve, 700));
      if (mode.failSkills) return error(response, 503, "unavailable");
      if (request.method === "PUT") user.skills = input.names.map((name, index) => ({ id: "user-skill-" + index, name: name.trim().toLowerCase() }));
      if (request.method === "POST") {
        const name = input.name.trim().toLowerCase();
        if (!name || name.length > 100) return error(response, 422, "invalid_skill");
        let skill = skillList.find((item) => item.name === name);
        if (!skill) { skill = { id: randomUUID(), name }; skillList.push(skill); }
        if (!user.skills.some((item) => item.name === name)) user.skills.push(skill);
      }
      if (request.method === "DELETE") {
        const name = decodeURIComponent(url.pathname.split("/").at(-1)).trim().toLowerCase();
        if (!user.skills.some((item) => item.name === name)) return error(response, 404, "skill_not_found");
        user.skills = user.skills.filter((item) => item.name !== name);
      }
    }
    reply(response, 200, user.skills); return;
  }
  if (url.pathname === "/api/v1/skills") {
    if (mode.catalogDelay) await new Promise((resolve) => setTimeout(resolve, 700));
    if (mode.catalogOffline) return error(response, 503, "unavailable");
    reply(response, 200, [...skillList].sort((a, b) => a.name.localeCompare(b.name))); return;
  }
  if (url.pathname === "/api/v1/opportunities/recommended") {
    if (mode.failMatch) return error(response, 503, "unavailable");
    const ranked = searched(url).filter((job) => url.searchParams.get("include_ineligible") === "true" || job.eligibility !== "not_eligible").sort((a, b) => b.score - a.score)
      .map((job) => ({ opportunity: publicJob(job), match: { score: job.score, eligibility: job.eligibility === "review" ? "unknown" : job.eligibility, components: { skills: 80, field_fit: 90 }, reasons: ["Your study field matches this internship."] }, eligibility: { status: job.eligibility, reasons: [] } }));
    reply(response, 200, page(url, ranked)); return;
  }
  if (url.pathname === "/api/v1/saved-searches" && request.method === "GET") { reply(response, 200, { items: [] }); return; }
  if (url.pathname.endsWith("/match")) { if (mode.failMatch) return error(response, 503, "unavailable"); reply(response, 200, { score: 84, eligibility: "possibly_eligible", components: { skills: 80, field_fit: 90, interests: 0, location: 60, ai: 0 }, reasons: ["Your study field matches this internship."] }); return; }
  if (url.pathname === "/api/v1/applications") { reply(response, 200, { items: [], total: 0 }); return; }
  error(response, 404, "not_found");
}
for (const port of [8300, 8301]) http.createServer((request, response) => handler(request, response).catch(() => error(response, 500, "test_error"))).listen(port, "127.0.0.1");
console.log("Isolated test services listening on loopback ports 8300 and 8301. No hosted services are used.");
