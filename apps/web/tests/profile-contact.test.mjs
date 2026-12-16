import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, access } from "node:fs/promises";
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
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const contact = await load("../src/lib/profile-contact.ts");
const editing = await load("../src/lib/profile-edit.ts");
const types = await load("../src/lib/api/types.ts");
const client = await load("../src/lib/api/client.ts");
const onboarding = await load("../src/lib/onboarding.ts");
const { ApiError } = client;

const profile = { id: "synthetic-profile", user_id: "synthetic-user", full_name: "Ada Lovelace", headline: null, bio: null, resume_url: null, degree_level: "bachelor", study_year: null,
  university: "Fixture University", field_of_study: "Computing", graduation_year: 2027, location: null, phone: null, linkedin_url: null, github_url: null, website_url: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
const filled = { phone: "+40 712 345 678", linkedin_url: "linkedin.com/in/ada-l", github_url: "ada-l", website_url: "ada.dev" };
const legacy = { linkedin: "https://www.linkedin.com/in/old-ada", github: "https://github.com/old-ada" };
const refused = (fields) => new ApiError(422, "validation_error", fields);

test("phone, LinkedIn and GitHub are required in the form; website is optional", () => {
  const empty = contact.contactDraft({});
  assert.deepEqual(Object.keys(contact.validateContact(empty)).sort(), ["github_url", "linkedin_url", "phone"]);
  assert.deepEqual(contact.validateContact({ ...filled, website_url: "" }), {});
  assert.deepEqual(contact.validateContact(empty, { required: false }), {}, "the API keeps them optional");
  assert.deepEqual([...contact.requiredContactFields], ["phone", "linkedin_url", "github_url"]);
});

// Every value below was checked against the API's ContactLinks validators (apps/api schemas/profile.py).
test("the form accepts the simple forms the API accepts and refuses what it refuses", () => {
  const accepted = {
    phone: ["+40 712 345 678", "0712-345-678", "021 (312) 45.67", "123456", "+1  555 0100 99"],
    linkedin_url: ["linkedin.com/in/ana-pop", "https://www.linkedin.com/in/ana-pop/?trk=public_profile", "ro.linkedin.com/in/ana", "www.linkedin.com/company/acme"],
    github_url: ["ana-pop", "github.com/ana-pop", "https://github.com/ana-pop/", "www.github.com/ana-pop"],
    website_url: ["ana.dev", "www.ana-pop.ro/portfolio", "https://ana.dev/?lang=en"],
  };
  const refusedValues = {
    phone: ["12345", "+40 712 345 678 901 234", "call me", "++40712345678", "(021) 312.45.67"],
    linkedin_url: ["http://linkedin.com/in/ana", "linkedin.com", "https://evil.test/linkedin.com/in/ana", "linkedin.com/in/ana pop"],
    github_url: ["http://github.com/ana", "github.com/ana/repo", "https://gitlab.com/ana", "-ana", "ana_pop"],
    website_url: ["http://ana.dev", "ftp://ana.dev", "localhost", "ana dev.ro", "https://" + "a".repeat(250) + ".dev"],
  };
  for (const [field, values] of Object.entries(accepted)) for (const value of values) assert.equal(contact.contactValueAccepted(field, value), true, field + " " + value);
  for (const [field, values] of Object.entries(refusedValues)) for (const value of values) assert.equal(contact.contactValueAccepted(field, value), false, field + " " + value);
  // A value the browser cannot parse is left to the API (it answers 422), so the form is never stricter; it never becomes a link.
  assert.equal(contact.contactValueAccepted("linkedin_url", "javascript:alert(1)//linkedin.com/in/x"), true);
  assert.equal(contact.contactHref("linkedin_url", "javascript:alert(1)//linkedin.com/in/x"), null);
});

test("old metadata links prefill LinkedIn and GitHub only when the profile has none", () => {
  assert.deepEqual(contact.contactDraft(profile, legacy), { phone: "", linkedin_url: legacy.linkedin, github_url: legacy.github, website_url: "" });
  const saved = { ...profile, linkedin_url: "https://www.linkedin.com/in/ada", github_url: "https://github.com/ada" };
  assert.deepEqual(contact.contactDraft(saved, legacy), { phone: "", linkedin_url: saved.linkedin_url, github_url: saved.github_url, website_url: "" }, "the profile wins");
  assert.deepEqual(contact.legacyLinksFromMetadata({ profile_linkedin_url: legacy.linkedin, profile_github_url: "javascript:alert(1)" }), { linkedin: legacy.linkedin, github: "" });
  assert.deepEqual(contact.legacyLinksFromMetadata(undefined), { linkedin: "", github: "" });
  // Prefilled values are changes against the empty profile, so the next Save writes them to the profile.
  assert.deepEqual(contact.changedContactFields(profile, contact.contactDraft(profile, legacy)), { linkedin_url: legacy.linkedin, github_url: legacy.github });
});

test("the metadata fallback carries a dated TODO with the reason for removing it", async () => {
  const source = await readFile(new URL("../src/lib/profile-contact.ts", import.meta.url), "utf8");
  assert.match(source, /TODO\(2026-12-16\): remove legacyLinksFromMetadata[\s\S]*20261215120000_profile_links_from_metadata/);
});

test("only changed contact fields are sent; a cleared field is sent as an empty string", () => {
  const saved = { ...profile, phone: "+40 712 345 678", website_url: "https://ada.dev" };
  const draft = contact.contactDraft(saved);
  assert.deepEqual(contact.changedContactFields(saved, draft), {});
  assert.deepEqual(contact.changedContactFields(saved, { ...draft, website_url: "  " }), { website_url: "" });
  assert.deepEqual(contact.changedContactFields(saved, { ...draft, github_url: " ada-l " }), { github_url: "ada-l" });
});

test("an API 422 names its fields: the client keeps the field names, never the raw messages", async () => {
  const body = { error: { code: "validation_error", message: "Request validation failed", details: [
    { loc: ["body", "phone"], msg: "Value error, phone must have 6-15 digits", type: "value_error" },
    { loc: ["body", "github_url"], msg: "Value error, github_url must be a GitHub profile", type: "value_error" },
    { loc: ["query", "page"], msg: "ignored", type: "x" },
  ] } };
  const api = client.createApiClient({ baseUrl: "http://127.0.0.1:9", getAccessToken: async () => "token", transport: async () => new Response(JSON.stringify(body), { status: 422 }) });
  const error = await api.request("/api/v1/profile", { method: "PATCH", body: {} }).catch((caught) => caught);
  assert.ok(error instanceof ApiError);
  assert.deepEqual([error.status, [...error.fields]], [422, ["phone", "github_url"]]);
  assert.doesNotMatch(error.message, /6-15/);
  const unreadable = client.createApiClient({ baseUrl: "http://127.0.0.1:9", getAccessToken: async () => "token", transport: async () => new Response("<html>", { status: 422 }) });
  assert.deepEqual([...(await unreadable.request("/api/v1/profile").catch((caught) => caught)).fields], []);
  assert.deepEqual(contact.contactFieldErrors(["phone", "headline"]), { phone: contact.contactMessages.phone });
});

async function saveAction({ current = profile, error } = {}) {
  const writes = [];
  const actions = await load("../src/app/(workspace)/profile/actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/lib/auth/account": { getAccountState: async () => ({ kind: "ready", user: { id: profile.user_id }, profile: current, api: { request: async (path, init) => {
      writes.push({ path, ...init });
      if (error) throw error;
      return { ...current, ...init.body, updated_at: "2026-12-16T00:00:00Z" };
    } } }) },
    "@/lib/api/client": { ApiError }, "@/lib/api/types": types, "@/lib/profile-edit": editing, "@/lib/profile-contact": contact,
  });
  return { save: actions.saveProfile, writes };
}

test("Profile saves phone and links with one PATCH /api/v1/profile", async () => {
  const { save, writes } = await saveAction();
  const result = await save({ headline: "Student", ...filled });
  assert.equal(result.success, "Profile saved.");
  assert.deepEqual(writes, [{ path: "/api/v1/profile", method: "PATCH", body: { headline: "Student", ...filled } }]);
  const cleared = await saveAction({ current: { ...profile, website_url: "https://ada.dev" } });
  await cleared.save({ website_url: "" });
  assert.deepEqual(cleared.writes.map((write) => write.body), [{ website_url: "" }], "an empty string clears");
  const nothing = await saveAction();
  assert.equal((await nothing.save({ website_url: "" })).success, "No changes to save.");
  assert.equal(nothing.writes.length, 0, "clearing an empty field sends nothing");
});

test("Profile shows a refused value next to its field", async () => {
  const local = await saveAction();
  const checked = await local.save({ phone: "12" });
  assert.deepEqual([checked.fields, local.writes.length], [{ phone: contact.contactMessages.phone }, 0], "checked before the request");
  const { save } = await saveAction({ error: refused(["linkedin_url"]) });
  const result = await save({ linkedin_url: "linkedin.com/in/ana" });
  assert.deepEqual(result.fields, { linkedin_url: contact.contactMessages.linkedin_url });
  assert.match(result.error, /highlighted fields/);
});

function hooks() {
  const values = [], refs = [];
  let index = 0, refIndex = 0;
  return {
    react: {
      useState(initial) { const slot = index++; if (!(slot in values)) values[slot] = typeof initial === "function" ? initial() : initial; return [values[slot], (next) => { values[slot] = typeof next === "function" ? next(values[slot]) : next; }]; },
      useRef(current) { const slot = refIndex++; if (!(slot in refs)) refs[slot] = { current }; return refs[slot]; },
      useEffect() {}, useCallback(callback) { return callback; }, useImperativeHandle(ref, create) { if (ref) ref.current = create(); },
    },
    render(Component, props) { index = 0; refIndex = 0; return Component(props); },
  };
}

async function editor(initialProfile, save, legacyLinks) {
  const h = hooks(), calls = [];
  const { ProfileEditor } = await load("../src/components/profile/profile-editor.tsx", {
    react: h.react, "react/jsx-runtime": runtime, "@/lib/profile-edit": editing, "@/lib/profile-contact": contact,
    "@/app/(workspace)/profile/actions": { saveProfile: async (fields) => { calls.push(fields); return save(fields); } },
    "@/components/profile/relocation-toggle": { RelocationToggle: "RelocationToggle" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
    "@/components/ui/input": { Input: "Input" }, "@/components/ui/select": { Select: "Select" }, "@/components/ui/graduation-year-select": { GraduationYearSelect: "GraduationYearSelect" },
    "@/components/ui/field": { Field: "Field", fieldControl: "" }, "@/components/ui/error-state": { ErrorState: "ErrorState" },
  });
  const ref = { current: null };
  const render = () => nodes(h.render(ProfileEditor, { initialProfile, legacyLinks, ref }));
  render(); ref.current.edit("phone");
  const input = (name) => render().find((node) => node.type === "Input" && node.props.name === name);
  const submit = () => render().find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  return { calls, input, submit, render };
}

test("the Profile editor marks phone, LinkedIn and GitHub as required and checks them before Save", async () => {
  const form = await editor(profile, async () => ({ profile }));
  const phone = form.input("phone");
  assert.deepEqual([phone.props.type, phone.props.autoComplete, phone.props.required, phone.props.requiredMark, phone.props.label], ["tel", "tel", true, true, "Phone"]);
  for (const name of ["linkedin_url", "github_url"]) assert.deepEqual([form.input(name).props.required, form.input(name).props.requiredMark], [true, true], name);
  assert.deepEqual([form.input("website_url").props.required, form.input("website_url").props.requiredMark], [false, false]);
  assert.ok(form.render().some((node) => node.type === "legend" && [node.props.children].flat().join("") === "Contact & links"));
  await form.submit();
  assert.equal(form.calls.length, 0, "Save is blocked while a required field is empty");
  assert.equal(form.input("phone").props.error, "Enter your phone number.");
  for (const [name, value] of Object.entries(filled)) form.input(name).props.onChange({ target: { value } });
  await form.submit();
  assert.deepEqual(form.calls, [filled]);
});

test("the Profile editor prefills old metadata links and shows API field errors next to the field", async () => {
  const form = await editor({ ...profile, phone: "+40 712 345 678" }, async () => ({ error: "Review the highlighted fields and try again.", fields: { github_url: contact.contactMessages.github_url } }), legacy);
  assert.equal(form.input("linkedin_url").props.value, legacy.linkedin);
  assert.equal(form.input("github_url").props.value, legacy.github);
  await form.submit();
  assert.deepEqual(form.calls, [{ linkedin_url: legacy.linkedin, github_url: legacy.github }], "Save moves them to the profile");
  assert.equal(form.input("github_url").props.error, contact.contactMessages.github_url);
  assert.equal(form.input("phone").props.error, undefined);
});

async function onboardingAction({ current = profile, error } = {}) {
  const requests = [], metadataWrites = [];
  const account = { kind: "ready", user: { id: profile.user_id }, profile: current, api: { request: async (path, init) => {
    requests.push({ path, ...init });
    if (error && init.method === "PATCH") throw error;
    return path.endsWith("/skills") ? [] : { ...current, ...init.body };
  } } };
  const actions = await load("../src/app/auth/actions.ts", {
    "next/headers": { headers: async () => new Headers() }, "next/navigation": { redirect(path) { throw new Error("redirect:" + path); } }, "next/cache": { revalidatePath() {} },
    "@/lib/auth/supabase-server": { createServerSupabaseClient: async () => ({ auth: { updateUser: async (value) => { metadataWrites.push(value); return {}; } } }), createDeferredSignupClient: async () => null },
    "@/lib/auth/server-config": { getPublicAuthConfig: () => null }, "@/lib/auth/social-providers": { isSocialProvider: () => false, socialProviderName: () => "" },
    "@/lib/auth/error-message": { authErrorMessage: () => "" }, "@/lib/auth/account": { getAccountState: async () => account },
    "@/lib/api/client": { ApiError }, "@/lib/api/types": types, "@/lib/onboarding": onboarding, "@/lib/profile-contact": contact,
  });
  const form = (values) => {
    const data = new FormData();
    const all = { full_name: "Ada Lovelace", degree_level: "bachelor", university: "Fixture University", field_of_study: "Computing", graduation_year: "2027", location: "", skills: JSON.stringify(["python"]), ...values };
    for (const [key, value] of Object.entries(all)) data.set(key, value);
    return data;
  };
  return { finish: (values) => actions.finishOnboarding({}, form(values)), requests, metadataWrites };
}

test("onboarding requires phone, LinkedIn and GitHub and saves all four on the profile, never in account metadata", async () => {
  const missing = await onboardingAction();
  const result = await missing.finish({ ...filled, phone: "" });
  assert.equal(result.fields.phone, "Enter your phone number.");
  assert.equal(missing.requests.length, 0);
  const done = await onboardingAction();
  await assert.rejects(done.finish(filled), /redirect:\/jobs/);
  const patch = done.requests.find((request) => request.method === "PATCH");
  assert.equal(patch.path, "/api/v1/profile");
  assert.deepEqual(Object.fromEntries(contact.contactFields.map((field) => [field, patch.body[field]])), filled);
  assert.deepEqual(done.metadataWrites, []);
});

test("onboarding shows an API refusal next to the field", async () => {
  const { finish } = await onboardingAction({ error: refused(["phone", "website_url"]) });
  const result = await finish(filled);
  assert.deepEqual(result.fields, { phone: contact.contactMessages.phone, website_url: contact.contactMessages.website_url });
});

test("nothing writes the old metadata links any more", async () => {
  await assert.rejects(access(new URL("../src/app/(workspace)/profile/social-actions.ts", import.meta.url)));
  const files = (await readdir(new URL("../src/", import.meta.url), { recursive: true })).filter((file) => /\.tsx?$/.test(file));
  const readers = [];
  for (const file of files) {
    const source = await readFile(new URL("../src/" + file.replaceAll("\\", "/"), import.meta.url), "utf8");
    if (/profile_(linkedin|github)_url/.test(source)) readers.push(file.replaceAll("\\", "/"));
    assert.doesNotMatch(source, /updateUser\([^)]*profile_(linkedin|github)_url/s, file);
  }
  assert.deepEqual(readers, ["lib/profile-contact.ts"], "read only, in the transitional helper");
});

test("onboarding has a Contact & links step with the same required fields", async () => {
  const source = await readFile(new URL("../src/components/onboarding/quick-onboarding.tsx", import.meta.url), "utf8");
  assert.match(source, /const steps = \["cv", "studies", "contact", "skills"/);
  assert.match(source, /requiredContactFields\.includes\(field\)/);
  assert.match(source, /type=\{field === "phone" \? "tel" : "text"\} autoComplete=\{field === "phone" \? "tel"/);
  assert.match(source, /name=\{field\} value=\{contact\[field\]\}/, "the values reach the server action");
});

test("Contact & links shows the phone as a tel: link, usernames and the website domain", async () => {
  const { ProfileContactLinks } = await load("../src/components/profile/profile-contact-links.tsx", {
    "react/jsx-runtime": runtime, "@/lib/profile-contact": contact, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
  });
  let edited = false;
  const saved = { phone: "+40 712 345 678", linkedin_url: "https://www.linkedin.com/in/ana-pop", github_url: "https://github.com/anapop", website_url: "https://www.ana-pop.dev/work" };
  const tree = nodes(ProfileContactLinks({ profile: saved, onEdit: () => { edited = true; } }));
  assert.ok(tree.some((node) => node.type === "h2" && [node.props.children].flat().join("") === "Contact & links"));
  assert.ok(tree.some((node) => node.type === "a" && node.props.href === "tel:+40712345678"));
  const rendered = tree.filter((node) => typeof node.type === "function").map((node) => [node.props.kind, node.props.href]);
  assert.deepEqual(rendered, [["linkedin", saved.linkedin_url], ["github", saved.github_url], ["website", saved.website_url]]);
  assert.equal(contact.linkHandle(saved.website_url, "website"), "ana-pop.dev");
  tree.find((node) => node.type === "Button").props.onClick();
  assert.equal(edited, true);
  const empty = nodes(ProfileContactLinks({ profile: {}, onEdit() {} }));
  assert.ok(empty.some((node) => node.props.children === "Add your phone number"));
  assert.ok(!empty.some((node) => node.type === "a"));
  assert.equal(contact.contactHref("linkedin_url", "javascript:alert(1)//linkedin.com/in/x"), null, "unsafe values never become links");
});
