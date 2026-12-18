import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
const { isProfileComplete, readOnboardingForm, validateOnboarding, validateSignupOnboarding, onboardingPayload } = await load("../src/lib/onboarding.ts");
const { publicAuthConfig } = await load("../src/lib/auth/config.ts");
const { isProfile } = await load("../src/lib/api/types.ts");
const { createApiClient, ApiError } = await load("../src/lib/api/client.ts");
const draft = { full_name: "Ada Lovelace", degree_level: "bachelor", university: "Test University", field_of_study: "Computer Science", graduation_year: "2027", location: "Bucharest, Romania", skills: [] };
const profile = { id: "profile-test", user_id: "user-test", headline: null, bio: null, resume_url: null, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", ...onboardingPayload(draft) };

test("completion requires studies, while city is optional", () => {
  assert.equal(isProfileComplete(profile), true);
  for (const key of ["degree_level", "university", "field_of_study", "graduation_year"]) assert.equal(isProfileComplete({ ...profile, [key]: null }), false, key);
  assert.equal(isProfileComplete({ ...profile, location: null }), true);
  assert.equal(isProfileComplete({ ...profile, university: "   " }), false);
  assert.equal(isProfileComplete({ ...profile, graduation_year: 2101 }), false);
  assert.equal(validateSignupOnboarding(draft).skills, "Add at least one skill to continue.");
  assert.deepEqual(validateSignupOnboarding({ ...draft, location: "", skills: ["typescript"] }), {});
});
test("runtime profile guard rejects incorrect field types", () => {
  assert.equal(isProfile(profile), true);
  assert.equal(isProfile({ ...profile, user_id: 1 }), false);
  assert.equal(isProfile({ ...profile, graduation_year: "2027" }), false);
  assert.equal(isProfile({ ...profile, degree_level: "doctorate" }), false);
  for (const field of ["headline", "bio", "resume_url"]) assert.equal(isProfile({ ...profile, [field]: 123 }), false);
  for (const field of ["created_at", "updated_at"]) assert.equal(isProfile({ ...profile, [field]: "invalid-date" }), false);
});
test("server validation rejects unsupported degrees, blank answers, fractional years and oversized skills", () => {
  const errors = validateOnboarding({ ...draft, degree_level: "other", university: " ", graduation_year: "2027.5", skills: ["x".repeat(101)] });
  assert.deepEqual(Object.keys(errors).sort(), ["degree_level", "graduation_year", "skills", "university"]);
  assert.ok(validateOnboarding({ ...draft, skills: Array(101).fill("test") }).skills);
});
test("form reader whitelists fields, trims and deduplicates skills", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries(draft)) form.set(key, key === "skills" ? JSON.stringify([" TypeScript ", "typescript", "React"]) : value);
  form.set("user_id", "another-user"); form.set("salary", "100000");
  const result = readOnboardingForm(form);
  assert.deepEqual(result.skills, ["typescript", "react"]);
  assert.equal("user_id" in result, false); assert.equal("salary" in onboardingPayload(result), false);
  form.set("skills", "not-json"); assert.equal(readOnboardingForm(form), null);
  form.set("skills", "[123]"); assert.equal(readOnboardingForm(form), null);
});
test("public configuration accepts missing setup and publishable keys, rejects privileged keys and unsafe URLs", () => {
  assert.equal(publicAuthConfig(), null);
  assert.equal(publicAuthConfig("https://example.supabase.co", "sb_publishable_test").url, "https://example.supabase.co");
  for (const url of ["bad-url", "http://example.com", "https://user:pass@example.com", "https://example.com/path", "https://example.com?key=value"]) assert.throws(() => publicAuthConfig(url, "sb_publishable_test"));
  assert.throws(() => publicAuthConfig("https://example.com", "sb_secret_forbidden"));
  // Test payloads are deliberately unsigned and are used only to check key classification, never authentication.
  for (const role of ["anon", "service_role"]) {
    const value = `test.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.unsigned`;
    if (role === "anon") assert.ok(publicAuthConfig("https://example.com", value));
    else assert.throws(() => publicAuthConfig("https://example.com", value));
  }
});
test("shared API transport sends provider token, JSON, no-store, timeout and refuses redirects", async () => {
  const api = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => "synthetic-test-token", transport: async (url, options) => {
    assert.equal(url.pathname, "/api/v1/profile"); assert.equal(options.headers.Authorization, "Bearer synthetic-test-token");
    assert.equal(options.cache, "no-store"); assert.equal(options.redirect, "error"); assert.ok(options.signal);
    assert.equal(options.method, "PATCH"); assert.deepEqual(JSON.parse(options.body), { location: "Test" });
    return Response.json({ ok: true });
  } });
  assert.deepEqual(await api.request("/api/v1/profile", { method: "PATCH", body: { location: "Test" } }), { ok: true });
});
test("shared API blocks cross-origin requests and missing sessions before making a request", async () => {
  let calls = 0;
  const api = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => null, transport: async () => { calls++; return Response.json({}); } });
  await assert.rejects(api.request("https://other.example/api/v1/profile"), ApiError);
  await assert.rejects(api.request("/unapproved"), ApiError);
  await assert.rejects(api.request("/api/v1/profile"), (error) => error.status === 401);
  assert.equal(calls, 0);
});
test("API failures never expose upstream bodies", async () => {
  for (const status of [401, 403, 422, 429, 500]) {
    const api = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => "test", transport: async () => new Response("private upstream detail", { status }) });
    await assert.rejects(api.request("/api/v1/profile"), (error) => error.status === status && !error.message.includes("private upstream"));
  }
  const api = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => "test", transport: async () => { throw new Error("private token"); } });
  await assert.rejects(api.request("/api/v1/profile"), (error) => error.status === 503 && !error.message.includes("private token"));
});

test("public catalog reads never request or forward an account token", async () => {
  let tokens = 0;
  const api = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => { tokens++; return "private-session"; }, transport: async (_url, options) => {
    assert.equal(options.headers.Authorization, undefined);
    return Response.json({ items: [] });
  } });
  await api.request("/api/v1/opportunities?is_active=true", { authentication: "none" });
  assert.equal(tokens, 0);
  await assert.rejects(api.request("/api/v1/profile", { authentication: "none" }), ApiError);
  await assert.rejects(api.request("/api/v1/opportunities", { authentication: "none", method: "POST" }), ApiError);
});

test("only public reads use the Next.js cache; account requests stay no-store", async () => {
  const { PUBLIC_REVALIDATE_SECONDS } = await load("../src/lib/api/client.ts");
  assert.equal(PUBLIC_REVALIDATE_SECONDS, 3600);
  const seen = [];
  const api = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => "synthetic-test-token", transport: async (url, options) => {
    seen.push({ path: url.pathname, options });
    return Response.json({});
  } });
  for (const path of ["/api/v1/opportunities?is_active=true", "/api/v1/opportunities/counts", "/api/v1/opportunities/00000000-0000-4000-8000-000000000001"]) {
    await api.request(path, { authentication: "none" });
  }
  await api.request("/api/v1/profile");
  await api.request("/api/v1/opportunities/counts");
  await api.request("/api/v1/applications", { method: "POST", body: { opportunity_id: "x" } });
  const [catalog, counts, detail, profile, authedCounts, write] = seen;
  for (const { path, options } of [catalog, counts, detail]) {
    assert.deepEqual(options.next, { revalidate: 3600 }, path + " is cached for an hour");
    assert.equal(options.cache, undefined, path + " must not also send no-store");
    assert.equal(options.headers.Authorization, undefined, path + " is shared, so it never carries a token");
  }
  for (const { path, options } of [profile, authedCounts, write]) {
    assert.equal(options.cache, "no-store", path + " is per user and never cached");
    assert.equal(options.next, undefined, path + " has no revalidate");
    assert.equal(options.headers.Authorization, "Bearer synthetic-test-token");
  }
  let calls = 0;
  const guarded = createApiClient({ baseUrl: "http://127.0.0.1:8300", getAccessToken: async () => "synthetic-test-token", transport: async () => { calls++; return Response.json({}); } });
  for (const [path, init] of [
    ["/api/v1/profile", { authentication: "none" }],
    ["/api/v1/applications", { authentication: "none" }],
    ["/api/v1/opportunities/x/match", { authentication: "none" }],
    ["/api/v1/opportunities", { authentication: "none", method: "POST" }],
    ["/api/v1/opportunities/x", { authentication: "none", method: "DELETE" }],
  ]) await assert.rejects(guarded.request(path, init), (error) => error.status === 400, path);
  assert.equal(calls, 0, "rejected public paths never reach the transport or the cache");
});

test("social provider input accepts only the three supported Supabase providers", async () => {
  const { isSocialProvider, socialProviderName, visibleSocialProviders } = await load("../src/lib/auth/social-providers.ts");
  assert.deepEqual(visibleSocialProviders.map((provider) => provider.id), ["google", "linkedin_oidc"]);
  for (const value of ["google", "apple", "linkedin_oidc"]) assert.equal(isSocialProvider(value), true);
  for (const value of ["linkedin", "unknown", null, "https://untrusted.example"]) assert.equal(isSocialProvider(value), false);
  assert.equal(socialProviderName("linkedin_oidc"), "LinkedIn");
});

test("email quota errors are distinct from request throttling and do not promise a reset time", async () => {
  const { authErrorMessage } = await load("../src/lib/auth/error-message.ts");
  const email = authErrorMessage({ code: "over_email_send_rate_limit", status: 429 });
  const requests = authErrorMessage({ code: "over_request_rate_limit", status: 429 });
  assert.match(email, /Confirmation emails/);
  assert.match(email, /inbox and spam/);
  assert.match(email, /sign in/);
  assert.doesNotMatch(email, /few minutes|60 seconds|one hour/i);
  assert.match(requests, /Too many authentication requests/);
  assert.doesNotMatch(requests, /Confirmation emails/);
  assert.equal(authErrorMessage({ status: 429 }), requests);
  assert.equal(authErrorMessage({ code: "invalid_credentials", status: 400 }), "Check your email and password and try again.");
});

test("CV proposals fill the onboarding form without erasing typed answers", async () => {
  const { prefillOnboarding } = await load("../src/lib/onboarding.ts");
  const typed = { full_name: "Account Name", degree_level: "", university: "Typed University", field_of_study: "", graduation_year: "", location: "Cluj", skills: ["sql"] };
  const filled = prefillOnboarding(typed, { profile: { degree_level: "bachelor", university: "University of Bucharest", field_of_study: "Computer Engineering", graduation_year: "2029", location: null }, skills: ["Python", "sql", " "] });
  assert.deepEqual(filled, { full_name: "Account Name", degree_level: "bachelor", university: "University of Bucharest", field_of_study: "Computer Engineering", graduation_year: "2029", location: "Cluj", skills: ["sql", "python"] });
  assert.equal(prefillOnboarding(typed, { profile: { degree_level: "phd" }, skills: [] }).degree_level, "", "unknown degree levels are ignored");
  // The name: the CV's, else the account's (already in the form), else empty.
  assert.equal(prefillOnboarding(typed, { profile: { full_name: " Ioana Pop " }, skills: [] }).full_name, "Ioana Pop", "the CV name wins");
  assert.equal(prefillOnboarding(typed, { profile: { full_name: null }, skills: [] }).full_name, "Account Name", "else the account name stays");
  assert.equal(prefillOnboarding({ ...typed, full_name: "" }, { profile: { full_name: "  " }, skills: [] }).full_name, "", "else empty");
});

test("the email/OAuth callback lands on /onboarding after a successful exchange; failures keep their sign-in messages", async () => {
  const { outputText } = ts.transpileModule(await readFile(new URL("../src/app/auth/callback/route.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const social = await load("../src/lib/auth/social-providers.ts");
  let exchange;
  const deps = {
    "next/server": { NextResponse: { redirect: (url, status) => ({ location: url.toString(), status }) } },
    "@/lib/auth/social-providers": social,
    "@/lib/auth/supabase-server": { createServerSupabaseClient: async () => ({ auth: { exchangeCodeForSession: (code) => exchange(code) } }) },
  };
  const exports = {};
  new Function("require", "exports", outputText)((name) => { assert.ok(name in deps, "unexpected import " + name); return deps[name]; }, exports);
  const call = (query) => exports.GET({ url: "http://localhost/auth/callback" + query, headers: new Headers({ host: "app.example" }), nextUrl: new URL("http://localhost/auth/callback" + query) });

  exchange = async () => ({ error: null });
  assert.deepEqual(await call("?code=ok"), { location: "http://app.example/onboarding", status: 303 }, "never /jobs directly: its loading.tsx streams before the onboarding redirect");
  assert.deepEqual(await call("?code=ok&flow=google"), { location: "http://app.example/onboarding", status: 303 });
  exchange = async () => ({ error: { message: "expired" } });
  assert.deepEqual(await call("?code=bad"), { location: "http://app.example/sign-in?confirmation-error=1", status: 303 });
  assert.deepEqual(await call("?code=bad&flow=google"), { location: "http://app.example/sign-in?oauth-error=google", status: 303 });
  exchange = async () => { throw new Error("network"); };
  assert.deepEqual(await call("?code=boom&flow=linkedin_oidc"), { location: "http://app.example/sign-in?oauth-error=linkedin_oidc", status: 303 });
  assert.deepEqual(await call(""), { location: "http://app.example/sign-in?confirmation-error=1", status: 303 }, "no code");
  assert.deepEqual(await call("?flow=unknown"), { location: "http://app.example/sign-in?confirmation-error=1", status: 303 });
});
