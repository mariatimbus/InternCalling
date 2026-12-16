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
const source = (file) => readFile(new URL(file, import.meta.url), "utf8");
const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");

const names = await load("../src/lib/account-name.ts");
const onboarding = await load("../src/lib/onboarding.ts");
const draft = { full_name: "Ada Lovelace", degree_level: "bachelor", university: "Test University", field_of_study: "Computer Science", graduation_year: "2027", location: "", skills: ["python"] };

test("the account name: full_name, else the LinkedIn/Google name, cleaned and capped", () => {
  assert.equal(names.metadataName({ full_name: " Ada  Lovelace ", name: "Other" }), "Ada Lovelace");
  assert.equal(names.metadataName({ full_name: "   ", name: "Ana-Maria Ștefănescu" }), "Ana-Maria Ștefănescu", "OIDC providers send `name`");
  assert.equal(names.metadataName({ name: 42 }), null);
  assert.equal(names.metadataName(null), null);
  assert.equal(names.metadataName({ name: "A".repeat(300) }).length, 255);
});

test("the displayed name is the saved profile name, else the email", () => {
  assert.equal(names.profileName({ full_name: "  Ioana   Pop " }), "Ioana Pop");
  assert.equal(names.profileName({ full_name: "" }), null);
  assert.equal(names.profileName({}), null, "older profiles without the field");
  assert.equal(names.displayName("Ioana Pop", "ioana@example.invalid"), "Ioana Pop");
  assert.equal(names.displayName(null, " ioana@example.invalid "), "ioana@example.invalid");
  assert.equal(names.displayName("", null), "");
});

test("the avatar initial comes from the saved name, else the email", async () => {
  const { accountInitial } = await load("../src/components/navigation/account-avatar.tsx", {
    "react/jsx-runtime": runtime, "next/image": { default: "Image" }, "next/link": { default: "Link" }, react: { useState: (value) => [value, () => {}] }, "@/components/ui/icon": { Icon: "Icon" },
  });
  assert.equal(accountInitial("ana@example.invalid", "ștefania Pop"), "Ș");
  assert.equal(accountInitial("ana@example.invalid", "  "), "A");
  assert.equal(accountInitial(null, null), "");
});

test("onboarding requires a full name of at most 255 characters, and sends it trimmed", () => {
  assert.deepEqual(onboarding.validateSignupOnboarding(draft), {});
  assert.equal(onboarding.validateOnboarding({ ...draft, full_name: "  " }).full_name, "Enter your full name to continue.");
  assert.equal(onboarding.validateOnboarding({ ...draft, full_name: "x".repeat(256) }).full_name, "Use 255 characters or fewer.");
  assert.equal(onboarding.onboardingPayload({ ...draft, full_name: "  Ada Lovelace " }).full_name, "Ada Lovelace");
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...draft, skills: JSON.stringify(draft.skills) })) form.set(key, value);
  assert.equal(onboarding.readOnboardingForm(form).full_name, "Ada Lovelace", "the hidden form field reaches the server action");
});

test("the onboarding form starts with the CV name, else the account name, else empty", () => {
  assert.equal(onboarding.initialFullName("Saved Name", "Account Name"), "Saved Name", "a name already saved in Profile");
  assert.equal(onboarding.initialFullName("  ", "Account Name"), "Account Name");
  assert.equal(onboarding.initialFullName(undefined, null), "");
  const start = { ...draft, full_name: onboarding.initialFullName("", "Account Name") };
  assert.equal(onboarding.prefillOnboarding(start, { profile: { full_name: "CV Name" }, skills: [] }).full_name, "CV Name", "the CV wins");
  assert.equal(onboarding.prefillOnboarding(start, { profile: {}, skills: [] }).full_name, "Account Name");
});

test("the onboarding page prefills the name from the profile, then the account", async () => {
  let state;
  const { default: Page } = await load("../src/app/onboarding/page.tsx", {
    "react/jsx-runtime": runtime, "next/navigation": { redirect(path) { throw new Error("redirect:" + path); } }, "@/lib/auth/account": { getAccountState: async () => state },
    "@/lib/onboarding": onboarding, "@/lib/profile-contact": await load("../src/lib/profile-contact.ts"), "@/components/auth/account-problem": { AccountProblem: "Problem" }, "@/components/auth/auth-boundary": { AuthBoundary: "Boundary" },
    "@/components/auth/sign-out-button": { SignOutButton: "SignOut" }, "@/components/brand/brand-logo": { BrandLogo: "Logo" }, "@/components/onboarding/quick-onboarding": { QuickOnboarding: "Quick" },
  });
  const initial = async (profileName, accountName) => {
    state = { kind: "ready", user: { id: "u1", accountName }, config: {}, api: { request: async () => [] }, profile: { full_name: profileName, degree_level: null, university: null, field_of_study: null, graduation_year: null, location: null } };
    return nodes(await Page({ searchParams: Promise.resolve({}) })).find((node) => node.type === "Quick").props.initial.full_name;
  };
  assert.equal(await initial("", "Ana Popescu"), "Ana Popescu", "LinkedIn/Google name when nothing is saved");
  assert.equal(await initial("Saved Name", "Ana Popescu"), "Saved Name");
  assert.equal(await initial("", null), "");
});

test("both onboarding flows ask for the name first, and the E2E onboarding fills it", async () => {
  const quick = await source("../src/components/onboarding/quick-onboarding.tsx");
  assert.match(quick, /<input type="hidden" name="full_name" value=\{draft\.full_name\} \/>/);
  assert.match(quick, /<Input label="Full name" value=\{draft\.full_name\} required maxLength=\{255\} autoComplete="name"/);
  assert.ok(quick.indexOf('label="Full name"') < quick.indexOf("<legend"), "before the degree");
  assert.match(quick, /current === "studies" \? \["full_name", "degree_level"/, "required to leave the step");
  for (const spec of ["./e2e/core-flow.spec.ts", "./e2e/projects-flow.spec.ts"]) assert.match(await source(spec), /\["Full name", "Ada Lovelace"\]/, spec);
});

test("Profile: Full name is the first field of the form and the card title above the headline", async () => {
  const editor = await source("../src/components/profile/profile-editor.tsx");
  assert.ok(editor.indexOf('{input("full_name")}') > 0 && editor.indexOf('{input("full_name")}') < editor.indexOf('{input("headline")}'));
  assert.match(editor, /beginEdit\("full_name"\)/, "Edit profile focuses the name");
  const title = editor.indexOf('"Add your full name"'), headline = editor.indexOf('"Add a headline to introduce yourself."');
  assert.ok(title > 0 && title < headline, "the name renders before the headline");
  assert.match(editor, /<h3 className=\{`text-xl font-semibold/, "as the card title");
});

test("CV reimport proposes the name, but never preselects it over a saved one", async () => {
  const profile = await load("../src/lib/profile-edit.ts"), experience = await load("../src/lib/experience.ts"), urls = await load("../src/lib/resume-link.ts"), skills = await load("../src/lib/profile-skills.ts");
  const withLinks = { "./experience": experience, "./resume-link": urls };
  const model = await load("../src/lib/resume-review.ts", { "./profile-edit": profile, "./experience": experience, "./projects": await load("../src/lib/projects.ts", withLinks),
    "./certificates": await load("../src/lib/certificates.ts", withLinks), "./honours": await load("../src/lib/honours.ts", withLinks), "./languages": await load("../src/lib/languages.ts", { "./resume-link": urls }),
    "./publications": await load("../src/lib/publications.ts", withLinks), "./profile-skills": skills });
  const empty = { full_name: "", headline: "", bio: "", degree_level: "", study_year: "", university: "", field_of_study: "", graduation_year: "", location: "" };
  const result = (saved) => ({ jobId: "j1", source: { id: "r1", revision: 1 }, warnings: [],
    snapshot: { profileRevision: "rev", profile: { ...empty, full_name: saved }, skills: [], collections: { experience: [], projects: [], certificates: [], honours: [], languages: [], publications: [] } },
    proposed: { profile: { full_name: "Ana Pop", university: "Test University" }, skills: [], collections: [] } });
  assert.equal(model.isParsingResult(result("")), true, "the API snapshot (full name and study year included) passes the guard");
  const fresh = model.selectProposals(result(""));
  assert.equal(fresh.profile.full_name.apply, true, "no saved name: the CV name is selected like other facts");
  const saved = model.selectProposals(result("Saved Name"));
  assert.equal(saved.profile.full_name.apply, false, "a saved name is kept unless the student ticks the proposal");
  assert.equal(saved.profile.full_name.value, "Ana Pop", "but the CV name is still offered");
  assert.equal(saved.profile.university.apply, true);
  assert.deepEqual(model.buildReviewChanges(result("Saved Name"), saved, "req").changes.profile, { university: "Test University" }, "confirming leaves the saved name alone");
  saved.profile.full_name.apply = true;
  assert.deepEqual(model.buildReviewChanges(result("Saved Name"), saved, "req").changes.profile, { full_name: "Ana Pop", university: "Test University" }, "ticked: it is sent");
});

test("the sidebar names the account with the saved name, else the email", async () => {
  let account;
  const { default: WorkspaceLayout } = await load("../src/app/(workspace)/layout.tsx", {
    "react/jsx-runtime": runtime, "next/navigation": { redirect() { throw new Error("redirected"); } },
    "@/lib/auth/account": { getAccountState: async () => account },
    "@/components/layout/app-shell": { AppShell: "AppShell" }, "@/components/auth/auth-boundary": { AuthBoundary: "AuthBoundary" },
    "@/components/auth/account-problem": { AccountProblem: "AccountProblem" }, "@/components/auth/sign-out-button": { SignOutButton: "SignOutButton" },
    "@/components/navigation/sidebar": { railItem: "RAIL-ITEM", railLabel: "RAIL-LABEL" }, "@/components/navigation/account-avatar": { AccountAvatar: "AccountAvatar" },
    "@/lib/account-name": names,
  });
  const user = { id: "u1", email: "ana@example.invalid", emailAddress: "ana@example.invalid", reviewer: false, avatarUrl: null };
  for (const [fullName, tooltip, avatarName] of [["Ana Pop", "Account: Ana Pop", "Ana Pop"], ["", "Account: ana@example.invalid", null]]) {
    account = { kind: "ready", config: {}, user, profile: { full_name: fullName } };
    const shell = nodes(await WorkspaceLayout({ children: "page" })).find((node) => node.type === "AppShell").props;
    const rail = nodes(shell.accountRail);
    assert.equal(text(rail.find((node) => node.props.className === "RAIL-LABEL")), tooltip);
    assert.equal(rail.find((node) => node.type === "AccountAvatar").props.name, avatarName);
    const lines = nodes(shell.account).filter((node) => node.type === "p").map(text);
    assert.deepEqual(lines, fullName ? [fullName, user.email] : [user.email], "the expanded sidebar shows the name above the email");
  }
});
