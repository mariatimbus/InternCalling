/**
 * Tells the InternCalling Autofill extension (apps/extension) to forget the student: the
 * `interncalling:disconnect` message it accepts from the site (apps/extension/src/sync.js).
 * Sent after the account is deleted. A missing extension, another browser or no answer is fine.
 * TODO: merge into lib/extension.ts (the job panel's helper) once that lands on develop.
 */

/** The extension's Chrome Web Store ID; override with NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID. */
export const EXTENSION_ID = process.env.NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID?.trim() || "ognpcdbhjbmimanibcchekioicbmblik";
export const DISCONNECT_TIMEOUT_MS = 1500;

type Runtime = { sendMessage?: (id: string, message: unknown, callback: (reply: unknown) => void) => void; readonly lastError?: unknown };

/** Resolves true only when the extension confirms; never rejects and never sends a token. */
export function disconnectExtension(timeoutMs = DISCONNECT_TIMEOUT_MS): Promise<boolean> {
  const chrome = (globalThis as { chrome?: { runtime?: Runtime } }).chrome;
  const runtime = chrome && typeof chrome === "object" ? chrome.runtime : undefined;
  if (!runtime || typeof runtime.sendMessage !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      runtime.sendMessage!(EXTENSION_ID, { type: "interncalling:disconnect" }, (reply) => {
        // Reading lastError marks it handled, so Chrome logs nothing when the extension is missing.
        finish(!runtime.lastError && !!reply && typeof reply === "object" && (reply as { ok?: unknown }).ok === true);
      });
    } catch { finish(false); }
  });
}
