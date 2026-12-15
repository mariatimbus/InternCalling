/*
 * Service worker: receives the access token from the InternCalling site and the
 * "Sync again" click from the popup, and hands both to sync.js. Messages from
 * content scripts on job boards are ignored: they never need the token.
 */
importScripts("sync.js");

const { handleExternal, handleInternal } = globalThis.InternCallingSync;

function deps() {
  return {
    fetch: (...args) => fetch(...args),
    local: chrome.storage.local,
    session: chrome.storage.session,
    now: () => Date.now(),
    version: chrome.runtime.getManifest().version,
  };
}

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  handleExternal(message, sender, deps()).then(sendResponse, () =>
    sendResponse({ ok: false, error: "unavailable" })
  );
  return true; // the reply comes asynchronously
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only the extension's own pages (the popup), not content scripts in job-board tabs.
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  handleInternal(message, deps()).then(sendResponse, () =>
    sendResponse({ ok: false, error: "unavailable" })
  );
  return true;
});
