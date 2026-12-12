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
const jsx = (type, props) => ({ type, props: props ?? {} });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");
const link = { default: "Link", __esModule: true };
const source = (file) => readFile(new URL(file, import.meta.url), "utf8");

const avatarLib = await load("../src/lib/account-avatar.ts");
const google = "https://lh3.googleusercontent.com/a/ACg8ocJ=s96-c";
const linkedin = "https://media.licdn.com/dms/image/v2/abc/profile-displayphoto-shrink_100_100/0/1";

test("the profile picture comes from avatar_url, then picture, and only from Google or LinkedIn over https", () => {
  const { avatarFromMetadata, AVATAR_HOSTS } = avatarLib;
  assert.deepEqual([...AVATAR_HOSTS], ["lh3.googleusercontent.com", "media.licdn.com"]);
  assert.equal(avatarFromMetadata({ avatar_url: google, picture: linkedin }), google, "avatar_url first");
  assert.equal(avatarFromMetadata({ picture: linkedin }), linkedin, "then picture (LinkedIn OIDC)");
  assert.equal(avatarFromMetadata({ avatar_url: "https://evil.example/a.png", picture: google }), google, "an unknown host is skipped");
  for (const bad of ["http://lh3.googleusercontent.com/a", "https://lh3.googleusercontent.com:8443/a", "https://user:pw@media.licdn.com/a", "not a url", 42, null, "https://" + "a".repeat(2050)]) {
    assert.equal(avatarFromMetadata({ avatar_url: bad }), null, String(bad).slice(0, 40));
  }
  assert.equal(avatarFromMetadata(undefined), null);
  assert.equal(avatarFromMetadata({}), null);
});

test("Next.js allows exactly those image hosts, and the verified user carries the picture without touching sign-in", async () => {
  const config = await source("../next.config.ts");
  assert.match(config, /import \{ AVATAR_HOSTS \} from "\.\/src\/lib\/account-avatar";/);
  assert.match(config, /images: \{ remotePatterns: AVATAR_HOSTS\.map\(\(hostname\) => \(\{ protocol: "https" as const, hostname, pathname: "\/\*\*" \}\)\) \}/);
  const account = await source("../src/lib/auth/account.ts");
  assert.match(account, /avatarUrl: avatarFromMetadata\(data\.user\.user_metadata\)/, "read from the user verified with getUser()");
});

/** AccountAvatar with a tiny useState, so a failed picture can be re-rendered. */
async function avatarModule() {
  const slots = [];
  let cursor = 0;
  const react = { useState: (value) => { const slot = cursor++; if (!(slot in slots)) slots[slot] = value; return [slots[slot], (next) => { slots[slot] = next; }]; } };
  const avatar = await load("../src/components/navigation/account-avatar.tsx", {
    react, "react/jsx-runtime": runtime, "next/image": { default: "Image", __esModule: true }, "next/link": link, "@/components/ui/icon": { Icon: "Icon" },
  });
  return { ...avatar, render: (props) => { cursor = 0; return avatar.AccountAvatar(props); }, reset: () => { slots.length = 0; } };
}

test("the avatar shows the picture, else the email's initial, else the profile icon, and falls back to the initial if the picture fails", async () => {
  const { render, reset, accountInitial } = await avatarModule();
  assert.equal(accountInitial("  ana@example.invalid"), "A");
  assert.equal(accountInitial(null), "");
  let mark = render({ email: "ana@example.invalid", imageUrl: google });
  assert.equal(mark.props["aria-hidden"], "true", "decorative: the caller names it");
  assert.match(mark.props.className, /rounded-full .*overflow-hidden|overflow-hidden .*rounded-full/);
  const image = mark.props.children;
  assert.deepEqual([image.type, image.props.src, image.props.alt, image.props.referrerPolicy], ["Image", google, "", "no-referrer"]);
  image.props.onError();
  mark = render({ email: "ana@example.invalid", imageUrl: google });
  assert.equal(mark.props.children, "A", "a picture that does not load falls back to the initial");
  reset();
  assert.equal(render({ email: "bianca@example.invalid", imageUrl: null }).props.children, "B", "no picture: the initial");
  for (const email of [undefined, null, "   "]) {
    reset();
    const icon = render({ email, imageUrl: null }).props.children;
    assert.deepEqual([icon.type, icon.props.name], ["Icon", "profile"], "no picture and no address: the profile icon");
  }
  reset();
  const failedWithoutEmail = render({ email: null, imageUrl: linkedin });
  failedWithoutEmail.props.children.props.onError();
  assert.equal(render({ email: null, imageUrl: linkedin }).props.children.props.name, "profile", "a failed picture without an address shows the icon");
  reset();
  assert.match(render({ email: "a@example.invalid", size: "md" }).props.className, /size-9/);
  assert.match(render({ email: "a@example.invalid" }).props.className, /size-7/, "the rail keeps the small size");
});

test("the profile link is the avatar in a 44px target named Your profile, with a hover and focus tooltip", async () => {
  const { ProfileAvatarLink } = await avatarModule();
  const anchor = ProfileAvatarLink({ email: "ana@example.invalid", imageUrl: google });
  assert.equal(anchor.type, "Link");
  assert.equal(anchor.props.href, "/profile");
  assert.equal(anchor.props["aria-label"], "Your profile");
  assert.match(anchor.props.className, /group relative inline-flex size-11/);
  const [avatar, tooltip] = anchor.props.children;
  assert.equal(avatar.props.imageUrl, google);
  assert.equal(avatar.props.size, "md");
  assert.deepEqual([text(tooltip), tooltip.props["aria-hidden"]], ["Your profile", "true"]);
  assert.match(tooltip.props.className, /opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100/);
  assert.match(tooltip.props.className, /motion-safe:transition-opacity/);
});

test("Jobs uses the avatar link at every width, and the collapsed rail the avatar with the picture", async () => {
  const listing = await source("../src/app/(workspace)/jobs/jobs-listing.tsx");
  assert.match(listing, /<ProfileAvatarLink email=\{user\?\.emailAddress\} name=\{profileName\(profile\)\} imageUrl=\{user\?\.avatarUrl\} \/>/, "the saved name gives the initial");
  assert.doesNotMatch(listing, />Your profile<\/Link>|lg:hidden"><Account/, "no text link and no breakpoint split");
  const layout = await source("../src/app/(workspace)/layout.tsx");
  assert.match(layout, /<AccountAvatar email=\{emailAddress\} name=\{fullName\} imageUrl=\{avatarUrl\} \/>/);
});

async function publicNav(pathname = "/") {
  return (await load("../src/components/navigation/public-nav.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "next/navigation": { usePathname: () => pathname }, "./account-avatar": { ProfileAvatarLink: "ProfileAvatarLink" },
  })).PublicNav;
}

test("the public menu: Sign in and Open workspace for visitors; the avatar and Go to your jobs for a signed-in student, Finish your profile for an unfinished one", async () => {
  const PublicNav = await publicNav("/explore");
  const visitor = nodes(PublicNav({ account: null }));
  assert.deepEqual(visitor.filter((node) => node.type === "Link").map((node) => [text(node), node.props.href]),
    [["Home", "/"], ["Explore", "/explore"], ["Companies", "/companies"], ["Sign in", "/sign-in"], ["Open workspace", "/jobs"]]);
  assert.ok(!visitor.some((node) => node.type === "ProfileAvatarLink"));
  const student = nodes(PublicNav({ account: { email: "ana@example.invalid", name: "Ana Pop", imageUrl: google, profileComplete: true } }));
  assert.deepEqual(student.filter((node) => node.type === "Link").map((node) => [text(node), node.props.href]),
    [["Home", "/"], ["Explore", "/explore"], ["Companies", "/companies"], ["Go to your jobs", "/jobs"]], "Home stays");
  assert.deepEqual(student.find((node) => node.type === "ProfileAvatarLink").props, { email: "ana@example.invalid", name: "Ana Pop", imageUrl: google });
  assert.ok(!student.some((node) => ["Sign in", "Open workspace"].includes(text(node))));
  const jobs = student.find((node) => node.type === "Link" && text(node) === "Go to your jobs");
  assert.match(jobs.props.className, /^inline-flex min-h-11 .*bg-primary/, "a 44px primary button, visible at every width");
  assert.equal(student.find((node) => text(node) === "Explore").props["aria-current"], "page", "the current page is still marked");
  assert.match(student[0].props.className, /flex min-w-0 flex-wrap items-center justify-end/, "the menu wraps instead of overflowing at 320px");
  const unfinished = nodes(PublicNav({ account: { email: "ana@example.invalid", imageUrl: null, profileComplete: false } }));
  assert.deepEqual(unfinished.filter((node) => node.type === "Link").map((node) => [text(node), node.props.href]),
    [["Home", "/"], ["Explore", "/explore"], ["Companies", "/companies"], ["Finish your profile", "/onboarding"]], "no Sign in for a signed-in student");
  assert.deepEqual(unfinished.find((node) => node.type === "ProfileAvatarLink").props, { email: "ana@example.invalid", name: null, imageUrl: null }, "the avatar too; no saved name yet");
  assert.ok(!unfinished.some((node) => ["Sign in", "Open workspace", "Go to your jobs"].includes(text(node))));
  assert.equal(unfinished.find((node) => node.type === "Link" && text(node) === "Finish your profile").props.className, jobs.props.className, "the same primary button");
});

test("the public layout and the landing page share the Companies session check; nothing redirects", async () => {
  let viewer = null;
  const { default: PublicLayout } = await load("../src/app/(public)/layout.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/brand/brand-logo": { BrandLogo: "BrandLogo" },
    "@/components/navigation/public-nav": { PublicNav: "PublicNav" }, "@/lib/company-viewer": { getPublicViewer: async () => viewer },
  });
  const nav = async () => nodes(await PublicLayout({ children: "page" })).find((node) => node.type === "PublicNav").props.account;
  assert.equal(await nav(), null);
  viewer = { email: "ana@example.invalid", imageUrl: google, profileComplete: false };
  assert.equal(await nav(), viewer, "passed as is");
  for (const file of ["../src/app/(public)/layout.tsx", "../src/app/(public)/page.tsx"]) {
    const code = await source(file);
    assert.match(code, /import \{ getPublicViewer \} from "@\/lib\/company-viewer";/, file + " reuses the check");
    assert.doesNotMatch(code, /getAccountState|getVerifiedAuth|redirect\(/, file + " neither duplicates the check nor redirects");
  }
});

test("one session check: Companies takes only completed accounts, the public pages both states, and only four fields leave the server", async () => {
  const onboarding = await load("../src/lib/onboarding.ts");
  const complete = { degree_level: "master", university: "TU Munich", field_of_study: "Informatics", graduation_year: 2027 };
  let state;
  let reads = 0;
  const once = (fn) => { let memo; return () => memo ??= fn(); };
  const viewers = async () => {
    reads = 0;
    const lib = await load("../src/lib/company-viewer.ts", {
      "server-only": {}, react: { cache: once }, "@/lib/onboarding": onboarding, "@/lib/account-name": await load("../src/lib/account-name.ts"),
      "@/lib/auth/account": { getAccountState: async () => { reads += 1; if (state instanceof Error) throw state; return state; } },
    });
    return [await lib.getCompanyViewer(), await lib.getPublicViewer()];
  };
  const user = { id: "u1", emailAddress: "ana@example.invalid", avatarUrl: google, reviewer: false };
  state = { kind: "ready", user, api: "api", config: {}, profile: { ...complete, full_name: "  Ana  Pop " } };
  let [company, publicViewer] = await viewers();
  assert.equal(company.api, "api");
  assert.deepEqual(publicViewer, { email: "ana@example.invalid", name: "Ana Pop", imageUrl: google, profileComplete: true });
  assert.equal(reads, 1, "the account is read once per request");
  state = { ...state, profile: { ...complete, graduation_year: null } };
  [company, publicViewer] = await viewers();
  assert.equal(company, null, "an unfinished account keeps the public company pages (no scores)");
  assert.deepEqual(publicViewer, { email: "ana@example.invalid", name: null, imageUrl: google, profileComplete: false });
  for (const other of [{ kind: "guest" }, { kind: "unavailable" }, { kind: "profile-error", message: "x" }, new Error("down")]) {
    state = other;
    assert.deepEqual(await viewers(), [null, null], JSON.stringify(other.kind ?? "error"));
  }
  const companies = await source("../src/app/(companies)/layout.tsx");
  assert.match(companies, /getCompanyViewer\(\)/, "the company pages still use the completed-only check");
});

test("the landing hero: Create a free account for visitors, See your matches to /jobs for a signed-in student, Finish your profile for an unfinished one", async () => {
  const { LandingHero } = await load("../src/components/landing/landing-hero.tsx", {
    "react/jsx-runtime": runtime, "next/link": link, "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" },
    "@/lib/landing-map": await load("../src/lib/landing-map.ts", { "./opportunities": await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) }) }), "./hero-map": { HeroMap: "HeroMap" }, "./hero-stats": { HeroStats: "HeroStats" },
  });
  const buttons = (viewer) => nodes(LandingHero({ counts: null, latest: null, openTotal: null, viewer })).filter((node) => node.type === "Link" && !node.props.href.startsWith("/explore"));
  assert.deepEqual(buttons(null).map((node) => [text(node), node.props.href]), [["Create a free account", "/sign-up"]]);
  assert.deepEqual(buttons(undefined).map((node) => [text(node), node.props.href]), [["Create a free account", "/sign-up"]], "visitor by default");
  assert.deepEqual(buttons("complete").map((node) => [text(node), node.props.href]), [["See your matches", "/jobs"]]);
  assert.deepEqual(buttons("incomplete").map((node) => [text(node), node.props.href]), [["Finish your profile", "/onboarding"]]);
  for (const viewer of ["complete", "incomplete"]) assert.equal(buttons(viewer)[0].props.className, buttons(null)[0].props.className, "same look in every state");
});

test("Back to home on the account pages is an outlined pill with a left arrow in a blue circle that slides left on hover", async () => {
  const { BackToHomeLink } = await load("../src/components/auth/back-to-home-link.tsx", { "react/jsx-runtime": runtime, "next/link": link, "@/components/ui/icon": { Icon: "Icon" } });
  const pill = BackToHomeLink();
  assert.equal(pill.type, "Link");
  assert.equal(pill.props.href, "/");
  for (const name of ["group", "inline-flex", "min-h-11.5", "rounded-full", "border", "border-border", "bg-surface", "hover:border-primary", "hover:bg-primary", "hover:text-on-primary", "motion-safe:transition-colors"]) {
    assert.ok(pill.props.className.split(" ").includes(name), name);
  }
  const [circle, label] = pill.props.children;
  assert.equal(label, "Back to home", "the arrow comes before the text");
  assert.equal(circle.props["aria-hidden"], "true");
  for (const name of ["rounded-full", "bg-primary", "text-on-primary", "group-hover:bg-on-primary", "motion-safe:group-hover:-translate-x-[3px]"]) assert.ok(circle.props.className.split(" ").includes(name), name);
  assert.ok(!/(?<!motion-safe:)group-hover:-translate/.test(circle.props.className.replace(/motion-safe:group-hover:-translate-x-\[3px\]/, "")), "the slide only with motion allowed");
  assert.equal(circle.props.children.props.name, "arrow-left");
  // The View all pill it mirrors.
  const viewAll = await source("../src/components/landing/view-all-link.tsx");
  assert.match(viewAll, /motion-safe:group-hover:translate-x-\[3px\]/);
  const layout = await source("../src/app/(auth)/layout.tsx");
  assert.match(layout, /<BackToHomeLink \/>/, "sign-up, sign-in, forgot-password and reset-password share the layout");
  assert.doesNotMatch(layout, />Back to home<\/Link>/);
});
