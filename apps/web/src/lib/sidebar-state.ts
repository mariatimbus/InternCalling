/**
 * Collapsed state of the desktop workspace sidebar. The source of truth on the page is
 * `data-sidebar="collapsed"` on <html>, which the `sidebar-collapsed:` variant styles; it is
 * remembered in localStorage. Storage can be unavailable (private mode, blocked), so every access is guarded.
 */
export const SIDEBAR_STORAGE_KEY = "interncalling.sidebar";
export const SIDEBAR_CHANGE_EVENT = "interncalling:sidebar-change";
const COLLAPSED = "collapsed";

/** Inline script for the first paint: applies the remembered state before the sidebar is drawn, so it does not flash open. */
export const sidebarStateScript = `try{if(localStorage.getItem(${JSON.stringify(SIDEBAR_STORAGE_KEY)})===${JSON.stringify(COLLAPSED)})document.documentElement.dataset.sidebar=${JSON.stringify(COLLAPSED)}}catch(e){}`;

export function readStoredSidebarCollapsed(): boolean {
  try { return globalThis.localStorage?.getItem(SIDEBAR_STORAGE_KEY) === COLLAPSED; } catch { return false; }
}

function applyToDocument(collapsed: boolean) {
  const root = document.documentElement;
  if (collapsed) root.dataset.sidebar = COLLAPSED;
  else delete root.dataset.sidebar;
}

let synced = false;
/** Current state. The first read also applies the stored value, for a workspace reached by client-side navigation (the inline script did not run). */
export function getSidebarCollapsed(): boolean {
  if (!synced) {
    synced = true;
    if (readStoredSidebarCollapsed()) applyToDocument(true);
  }
  return document.documentElement.dataset.sidebar === COLLAPSED;
}

export function setSidebarCollapsed(collapsed: boolean) {
  synced = true;
  applyToDocument(collapsed);
  try {
    if (collapsed) globalThis.localStorage?.setItem(SIDEBAR_STORAGE_KEY, COLLAPSED);
    else globalThis.localStorage?.removeItem(SIDEBAR_STORAGE_KEY);
  } catch { /* The choice still applies to this page. */ }
  window.dispatchEvent(new Event(SIDEBAR_CHANGE_EVENT));
}

/** useSyncExternalStore subscription: changes from this tab, and from other tabs through the storage event. */
export function subscribeSidebar(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SIDEBAR_STORAGE_KEY && event.key !== null) return;
    applyToDocument(readStoredSidebarCollapsed());
    onChange();
  };
  window.addEventListener(SIDEBAR_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SIDEBAR_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Server render and hydration start expanded; the inline script has already drawn the right width. */
export const getServerSidebarCollapsed = () => false;
