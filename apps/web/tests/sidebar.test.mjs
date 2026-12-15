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
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = (tree) => [tree?.props?.children].flat(Infinity).map((child) => typeof child === "string" ? child : child && typeof child === "object" ? text(child) : "").join("");

/** A fake <html>, window and localStorage; `blocked` makes every storage call throw. */
function installBrowser(t, { stored = null, blocked = false } = {}) {
  const previous = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  const store = new Map(stored === null ? [] : [["interncalling.sidebar", stored]]);
  const listeners = new Map();
  const dataset = {};
  const guard = (run) => (...args) => { if (blocked) throw new Error("SecurityError"); return run(...args); };
  globalThis.localStorage = { getItem: guard((key) => store.get(key) ?? null), setItem: guard((key, value) => store.set(key, String(value))), removeItem: guard((key) => store.delete(key)) };
  globalThis.document = { documentElement: { dataset } };
  globalThis.window = {
    addEventListener: (type, listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    removeEventListener: (type, listener) => listeners.set(type, (listeners.get(type) ?? []).filter((entry) => entry !== listener)),
    dispatchEvent: (event) => { for (const listener of listeners.get(event.type) ?? []) listener(event); return true; },
  };
  t.after(() => Object.assign(globalThis, previous));
  return { store, dataset, listeners, emit: (type, event) => { for (const listener of listeners.get(type) ?? []) listener(event); } };
}

const loadState = () => load("../src/lib/sidebar-state.ts");

test("the collapsed state is read from and written to localStorage and mirrored on <html>", async (t) => {
  const browser = installBrowser(t);
  const state = await loadState();
  assert.equal(state.getServerSidebarCollapsed(), false, "server render starts expanded");
  assert.equal(state.getSidebarCollapsed(), false);
  let changes = 0;
  const unsubscribe = state.subscribeSidebar(() => { changes += 1; });

  state.setSidebarCollapsed(true);
  assert.equal(browser.store.get("interncalling.sidebar"), "collapsed");
  assert.equal(browser.dataset.sidebar, "collapsed");
  assert.equal(state.getSidebarCollapsed(), true);
  assert.equal(changes, 1, "subscribers hear the change");

  state.setSidebarCollapsed(false);
  assert.equal(browser.store.has("interncalling.sidebar"), false, "expanded is the default, so nothing is stored");
  assert.equal(browser.dataset.sidebar, undefined);
  assert.equal(state.getSidebarCollapsed(), false);

  browser.store.set("interncalling.sidebar", "collapsed");
  browser.emit("storage", { key: "interncalling.sidebar" });
  assert.equal(state.getSidebarCollapsed(), true, "another tab's change is applied");
  assert.equal(changes, 3);
  browser.emit("storage", { key: "unrelated" });
  assert.equal(changes, 3);
  unsubscribe();
  assert.equal(browser.listeners.get("storage").length, 0);
});

test("a remembered collapsed rail is applied on the first read, after client-side navigation", async (t) => {
  const browser = installBrowser(t, { stored: "collapsed" });
  const state = await loadState();
  assert.equal(browser.dataset.sidebar, undefined, "no inline script ran");
  assert.equal(state.getSidebarCollapsed(), true);
  assert.equal(browser.dataset.sidebar, "collapsed");
});

test("blocked storage never throws and the choice still applies to the page", async (t) => {
  const browser = installBrowser(t, { blocked: true });
  const state = await loadState();
  assert.equal(state.readStoredSidebarCollapsed(), false);
  assert.equal(state.getSidebarCollapsed(), false);
  assert.doesNotThrow(() => state.setSidebarCollapsed(true));
  assert.equal(browser.dataset.sidebar, "collapsed");
  assert.equal(state.getSidebarCollapsed(), true);
});

test("the inline first-paint script applies only a stored collapsed value and survives blocked storage", async (t) => {
  const { sidebarStateScript } = await loadState();
  for (const [stored, blocked, expected] of [["collapsed", false, "collapsed"], [null, false, undefined], ["expanded", false, undefined], ["collapsed", true, undefined]]) {
    const browser = installBrowser(t, { stored, blocked });
    assert.doesNotThrow(() => new Function("localStorage", "document", sidebarStateScript)(globalThis.localStorage, globalThis.document));
    assert.equal(browser.dataset.sidebar, expected);
  }
});

const navigation = [{ href: "/jobs", label: "Jobs", icon: "jobs" }, { href: "/profile", label: "Profile", icon: "profile" }, { href: "/settings", label: "Settings", icon: "settings" }];
const { Sidebar } = await load("../src/components/navigation/sidebar.tsx", {
  "react/jsx-runtime": runtime, "next/link": { default: "Link", __esModule: true }, "next/image": { default: "Image", __esModule: true },
  "@/components/brand/brand-logo": { BrandLogo: "BrandLogo" }, "@/components/ui/icon": { Icon: "Icon" },
});

test("the toggle names its action and reports aria-expanded in both states", () => {
  let toggles = 0;
  for (const collapsed of [false, true]) {
    const tree = nodes(Sidebar({ items: navigation, activePath: "/jobs", collapsed, onToggleCollapsed: () => { toggles += 1; }, controlsId: "workspace-sidebar" }));
    const toggle = tree.find((node) => node.type === "button");
    assert.equal(toggle.props["aria-label"], collapsed ? "Expand sidebar" : "Collapse sidebar");
    assert.equal(toggle.props["aria-expanded"], !collapsed);
    assert.equal(toggle.props["aria-controls"], "workspace-sidebar");
    assert.equal(toggle.props.type, "button");
    assert.equal(nodes(toggle).find((node) => node.type === "Icon").props.name, "panel-left", "the same panel icon in both states");
    const tooltip = nodes(toggle).find((node) => node.type === "span");
    assert.equal(text(tooltip), collapsed ? "Expand sidebar" : "Collapse sidebar");
    assert.equal(tooltip.props["aria-hidden"], "true", "the aria-label already names the button");
    assert.match(tooltip.props.className, /^hidden sidebar-collapsed:block .*sidebar-collapsed:group-hover:opacity-100/, "tooltip only in the collapsed rail");
    // Top row: the logo, then the toggle at the right; stacked and centred when collapsed.
    const row = tree.find((node) => node.type === "div" && [node.props.children].flat().includes(toggle));
    const [logo] = [row.props.children].flat();
    assert.equal(logo.props["aria-label"], "InternCalling, go to Jobs");
    assert.equal(logo.props.href, "/jobs", "inside the workspace the logo leads to Jobs, not the landing page");
    assert.match(row.props.className, /mb-10 flex items-center justify-between gap-2 sidebar-collapsed:flex-col sidebar-collapsed:gap-3/);
    assert.ok(tree.indexOf(toggle) < tree.indexOf(tree.find((node) => node.type === "nav")), "the toggle sits above the navigation");
    assert.match(toggle.props.className, /-me-2 inline-flex size-10/);
    toggle.props.onClick();
  }
  assert.equal(toggles, 2);
  assert.ok(!nodes(Sidebar({ items: navigation, activePath: "/jobs" })).some((node) => node.type === "button"), "the mobile drawer has no collapse toggle");
});

test("every icon link keeps its page name as its accessible name, and the active page stays marked, in both states", () => {
  for (const collapsed of [false, true]) {
    const tree = nodes(Sidebar({ items: navigation, activePath: "/profile/edit", collapsed, onToggleCollapsed() {} }));
    const links = nodes(tree.find((node) => node.type === "nav")).filter((node) => node.type === "Link");
    assert.deepEqual(links.map((link) => text(link)), ["Jobs", "Profile", "Settings"], "the label stays in the link");
    for (const link of links) {
      const label = nodes(link).find((node) => node.type === "span");
      assert.match(label.props.className, /sidebar-collapsed:opacity-0/, "collapsed labels become tooltips, still in the accessibility tree");
      assert.ok(!/(?<!\S)(hidden|sr-only)(?!\S)/.test(label.props.className) && !/sidebar-collapsed:hidden/.test(label.props.className), "never display:none");
      assert.match(label.props.className, /sidebar-collapsed:group-hover:opacity-100 sidebar-collapsed:group-focus-visible:opacity-100/, "shown on hover and keyboard focus");
      assert.equal(link.props["aria-label"], undefined);
    }
    assert.deepEqual(links.map((link) => link.props["aria-current"]), [undefined, "page", undefined]);
    assert.match(links[1].props.className, /bg-primary\/10 font-semibold text-accent/);
  }
});

test("the account shows in full when expanded and as rail icons when collapsed", () => {
  const tree = nodes(Sidebar({ items: navigation, activePath: "/jobs", account: jsx("AccountFull", {}), accountRail: jsx("AccountRail", {}), onToggleCollapsed() {} }));
  const full = tree.findLast((node) => node.type === "div" && nodes(node).some((child) => child.type === "AccountFull"));
  assert.match(full.props.className, /sidebar-collapsed:hidden/);
  assert.ok(!nodes(full).some((node) => text(node) === "About InternCalling"), "About is a menu row of its own now");
  const rail = tree.find((node) => node.type === "div" && [node.props.children].flat().some((child) => child?.type === "AccountRail"));
  assert.match(rail.props.className, /^hidden .*sidebar-collapsed:block/);
  assert.ok(!nodes(Sidebar({ items: navigation, activePath: "/jobs" })).some((node) => node.type === "AccountRail"), "the mobile drawer has no rail account");
});

test("About InternCalling is a menu row to the landing page: small logo, discreet ↗, set apart above the account, a tooltip in the rail", () => {
  for (const props of [{ collapsed: false, onToggleCollapsed() {} }, { collapsed: true, onToggleCollapsed() {} }, { onNavigate() {} }]) {
    const tree = nodes(Sidebar({ items: navigation, activePath: "/jobs", account: jsx("AccountFull", {}), ...props }));
    const about = tree.find((node) => node.type === "Link" && text(node).includes("About InternCalling"));
    assert.equal(about.props.href, "/");
    assert.equal(about.props.onClick, props.onNavigate, "the drawer closes on navigation");
    assert.match(about.props.className, /^group relative flex min-h-11 items-center gap-3 rounded-control px-3 py-2.5 text-sm font-medium sidebar-collapsed:justify-center sidebar-collapsed:px-0 text-muted hover:bg-elevated hover:text-foreground$/, "the same height, rail centring and hover as the other rows");
    const [logo, label, arrow] = [about.props.children].flat();
    assert.deepEqual([logo.type, logo.props.src, logo.props.alt], ["Image", "/interncalling-logo.jpeg", ""], "the small logo, decorative");
    assert.match(logo.props.className, /size-5 .*rounded-full/, "in a circle");
    assert.equal(text(label), "About InternCalling");
    assert.match(label.props.className, /sidebar-collapsed:opacity-0.*sidebar-collapsed:group-hover:opacity-100/, "a tooltip in the collapsed rail, still the link's name");
    assert.deepEqual([text(arrow), arrow.props["aria-hidden"]], ["↗", "true"]);
    assert.match(arrow.props.className, /ms-auto .*opacity-60 sidebar-collapsed:hidden/, "discreet, at the end, gone in the rail");
    const section = tree.find((node) => node.type === "div" && [node.props.children].flat().includes(about));
    assert.match(section.props.className, /border-t border-line/, "a thin line above it");
    const bottom = tree.find((node) => node.type === "div" && [node.props.children].flat().includes(section));
    const order = [bottom.props.children].flat().filter(Boolean);
    assert.ok(order.indexOf(section) < order.findIndex((node) => nodes(node).some((child) => child.type === "AccountFull")), "above the account section");
    assert.ok(tree.indexOf(tree.find((node) => node.type === "nav")) < tree.indexOf(about), "after the menu");
  }
});

test("the compact Sign out runs the same action as the full button, with an accessible name and the rail tooltip", async () => {
  const actions = [];
  let pending = false;
  let error;
  const signOut = async () => ({});
  const { SignOutButton } = await load("../src/components/auth/sign-out-button.tsx", {
    "react/jsx-runtime": runtime,
    react: { useActionState: (run, initial) => { actions.push(run); return [error ? { error } : initial, "ACTION", pending]; } },
    "@/app/auth/actions": { signOut }, "@/lib/auth/action-state": {}, "@/components/ui/button": { Button: "Button" }, "@/components/ui/icon": { Icon: "Icon" },
    "@/lib/auth/supabase-browser": { createBrowserSupabaseClient: () => ({ auth: { signOut: async () => ({ error: null }) } }) },
    "./auth-boundary": { useAuthConfiguration: () => null },
  });
  const full = SignOutButton();
  const compact = SignOutButton({ compact: { className: "RAIL", labelClassName: "TIP" } });
  assert.equal(full.props.action, "ACTION");
  assert.equal(compact.props.action, "ACTION", "the same form action");
  assert.equal(actions[0].toString(), actions[1].toString(), "the same sign-out steps");
  const button = nodes(compact).find((node) => node.type === "button");
  assert.deepEqual({ type: button.props.type, label: button.props["aria-label"], className: button.props.className, disabled: button.props.disabled }, { type: "submit", label: "Sign out", className: "RAIL", disabled: false });
  assert.equal(nodes(button).find((node) => node.type === "Icon").props.name, "sign-out");
  const tip = nodes(button).find((node) => node.type === "span");
  assert.deepEqual({ text: text(tip), hidden: tip.props["aria-hidden"], className: tip.props.className }, { text: "Sign out", hidden: "true", className: "TIP" });
  assert.equal(text(nodes(full).find((node) => node.type === "Button")), "Sign out", "the full button is unchanged");

  pending = true; error = "We could not sign you out.";
  const busy = nodes(SignOutButton({ compact: { className: "RAIL", labelClassName: "TIP" } }));
  assert.equal(busy.find((node) => node.type === "button").props["aria-label"], "Signing out…");
  assert.equal(busy.find((node) => node.type === "button").props.disabled, true);
  assert.equal(busy.find((node) => node.props.role === "alert").props.children, error, "errors stay visible next to the rail");
});

test("the workspace layout gives the rail an Account mark and an icon Sign out, with or without an email address", async () => {
  let user;
  const { default: WorkspaceLayout } = await load("../src/app/(workspace)/layout.tsx", {
    "react/jsx-runtime": runtime, "next/navigation": { redirect() { throw new Error("redirected"); } },
    "@/lib/auth/account": { getAccountState: async () => ({ kind: "ready", config: {}, user }) },
    "@/components/layout/app-shell": { AppShell: "AppShell" }, "@/components/auth/auth-boundary": { AuthBoundary: "AuthBoundary" },
    "@/components/auth/account-problem": { AccountProblem: "AccountProblem" }, "@/components/auth/sign-out-button": { SignOutButton: "SignOutButton" },
    "@/components/navigation/sidebar": { railItem: "RAIL-ITEM", railLabel: "RAIL-LABEL" }, "@/components/navigation/account-avatar": { AccountAvatar: "AccountAvatar" },
    "@/lib/account-name": await load("../src/lib/account-name.ts"),
  });
  const shell = async () => nodes(await WorkspaceLayout({ children: "page" })).find((node) => node.type === "AppShell").props;
  for (const [current, expected] of [
    [{ id: "u1", email: "ana@example.invalid", emailAddress: "ana@example.invalid", reviewer: false, avatarUrl: "https://lh3.googleusercontent.com/a/ana" }, { mark: "ana@example.invalid", picture: "https://lh3.googleusercontent.com/a/ana", tooltip: "Account: ana@example.invalid" }],
    [{ id: "u2", email: "Your account", emailAddress: null, reviewer: false, avatarUrl: null }, { mark: null, picture: null, tooltip: "Account" }],
  ]) {
    user = current;
    const props = await shell();
    const rail = nodes(props.accountRail);
    const avatar = rail.find((node) => node.type === "AccountAvatar");
    assert.equal(avatar.props.email, expected.mark, "no address: null, so the avatar shows the profile icon");
    assert.equal(avatar.props.imageUrl, expected.picture, "the profile picture in the collapsed rail");
    assert.equal(text(rail.find((node) => node.props.className === "RAIL-LABEL")), expected.tooltip);
    assert.equal(rail.find((node) => node.type === "SignOutButton").props.compact.labelClassName, "RAIL-LABEL");
    assert.equal(text(nodes(props.account).find((node) => node.type === "p")), current.email, "the expanded sidebar keeps the label, including Your account");
  }
});

test("the desktop rail narrows through the collapsed variant with a short motion-safe width transition", async () => {
  let collapsed = true;
  const calls = [];
  const { AppShell } = await load("../src/components/layout/app-shell.tsx", {
    "react/jsx-runtime": runtime,
    react: { useState: (initial) => [initial, () => {}], useSyncExternalStore: (subscribe, snapshot, server) => { calls.push({ subscribe, snapshot, server }); return collapsed; } },
    "next/navigation": { usePathname: () => "/jobs" },
    "@/components/navigation/sidebar": { Sidebar: "Sidebar" }, "@/components/ui/button": { Button: "Button" }, "@/components/ui/drawer": { Drawer: "Drawer" },
    "@/components/ui/icon": { Icon: "Icon" }, "@/components/brand/brand-logo": { BrandLogo: "BrandLogo" },
    "@/lib/sidebar-state": { getServerSidebarCollapsed: "server", getSidebarCollapsed: "client", subscribeSidebar: "subscribe", sidebarStateScript: "SCRIPT", setSidebarCollapsed: (value) => calls.push({ set: value }) },
  });
  const tree = nodes(AppShell({ navigation, children: "page", accountRail: "RAIL ACCOUNT" }));
  assert.deepEqual(calls[0], { subscribe: "subscribe", snapshot: "client", server: "server" });
  const script = tree.find((node) => node.type === "script");
  assert.equal(script.props.dangerouslySetInnerHTML.__html, "SCRIPT");
  const aside = tree.find((node) => node.type === "aside");
  assert.ok(tree.indexOf(script) < tree.indexOf(aside), "the state is applied before the rail is parsed");
  assert.equal(aside.props.id, "workspace-sidebar");
  assert.equal(aside.props["data-sidebar-rail"], "");
  assert.match(aside.props.className, /lg:block xl:w-60 sidebar-collapsed:w-18 sidebar-collapsed:px-3 xl:sidebar-collapsed:w-18/);
  assert.match(aside.props.className, /motion-safe:transition-\[width,padding\] motion-safe:duration-200/);
  assert.ok(!/(?<!motion-safe:)transition/.test(aside.props.className));
  const rail = nodes(aside).find((node) => node.type === "Sidebar");
  assert.equal(rail.props.collapsed, true);
  assert.equal(rail.props.accountRail, "RAIL ACCOUNT");
  assert.equal(rail.props.controlsId, "workspace-sidebar");
  rail.props.onToggleCollapsed();
  assert.deepEqual(calls.at(-1), { set: false }, "the toggle flips the stored state");
  collapsed = false;
  nodes(AppShell({ navigation, children: "page" })).find((node) => node.type === "aside").props.children.props.onToggleCollapsed();
  assert.deepEqual(calls.at(-1), { set: true });

  const drawerRail = nodes(tree.find((node) => node.type === "Drawer")).find((node) => node.type === "Sidebar");
  assert.equal(drawerRail.props.onToggleCollapsed, undefined, "mobile navigation is unchanged");
  assert.equal(drawerRail.props.collapsed, undefined);
  assert.equal(drawerRail.props.accountRail, undefined);
});

test("the collapsed variant only matches inside the desktop rail", async () => {
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /@custom-variant sidebar-collapsed \(&:where\(\[data-sidebar="collapsed"\] \[data-sidebar-rail\], \[data-sidebar="collapsed"\] \[data-sidebar-rail\] \*\)\);/);
  const layout = await readFile(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /<html lang="en" suppressHydrationWarning>/, "the attribute set before hydration does not warn");
});
