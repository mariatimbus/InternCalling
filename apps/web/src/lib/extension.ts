/**
 * The InternCalling Autofill Chrome extension (apps/extension). The site talks to it with
 * chrome.runtime.sendMessage, as apps/extension/README.md ("For the web app") describes.
 */

/** The extension's Chrome Web Store ID. The only place the ID is written; override with NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID. */
export const EXTENSION_ID = process.env.NEXT_PUBLIC_INTERNCALLING_EXTENSION_ID?.trim() || "ognpcdbhjbmimanibcchekioicbmblik";

/**
 * The only site origin the extension answers (`externally_connectable` in apps/extension/manifest.json).
 * Elsewhere (localhost, preview deployments) the site shows nothing about the extension, so no false "install" prompt.
 * Override with NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN only together with the manifest.
 */
export const EXTENSION_SITE_ORIGIN = process.env.NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN?.trim() || "https://interncalling.vercel.app";

/** The extension's Chrome Web Store page (an unlisted listing: reachable only through this link). */
export const EXTENSION_STORE_URL = `https://chromewebstore.google.com/detail/${EXTENSION_ID}`;

/** Application sites the extension fills: the hosts of `content_scripts.matches` in apps/extension/manifest.json. */
export const AUTOFILL_HOSTS = [
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "job-boards.eu.greenhouse.io",
  "jobs.lever.co",
  "jobs.eu.lever.co",
  "jobs.ashbyhq.com",
] as const;

/** True only for an https link on exactly one of AUTOFILL_HOSTS (no subdomains, no other port, no credentials). */
export function extensionCanFill(url: string | null | undefined) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.port && !parsed.username && !parsed.password
      && (AUTOFILL_HOSTS as readonly string[]).includes(parsed.hostname);
  } catch {
    return false;
  }
}

type ExtensionRuntime = {
  sendMessage(extensionId: string, message: unknown, callback: (reply: unknown) => void): void;
  readonly lastError?: unknown;
};

function chromeObject(): { runtime?: Partial<ExtensionRuntime> } | null {
  const chrome = (globalThis as { chrome?: unknown }).chrome;
  return chrome && typeof chrome === "object" ? chrome as { runtime?: Partial<ExtensionRuntime> } : null;
}

/**
 * Chrome, Edge and Brave define `window.chrome` on every page; Safari and Firefox do not, and there
 * the site shows nothing about the extension. (`chrome.runtime` itself exists on a page only once an
 * extension that accepts the site is installed, so its absence means "not installed".)
 */
export function extensionBrowser() {
  return chromeObject() !== null;
}

/** Whether the extension can answer on this page: the allowed origin, in a Chromium browser. */
export function extensionSupportedHere(origin: string) {
  return origin === EXTENSION_SITE_ORIGIN && extensionBrowser();
}

/** Short waits: a missing extension never answers. Connecting reads the profile and CV first, so it gets longer. */
export const STATUS_TIMEOUT_MS = 1500;
export const CONNECT_TIMEOUT_MS = 20000;

/** Sends one message; resolves null when there is no runtime, Chrome reports lastError, or nothing answers in time. */
function send(message: object, timeoutMs: number): Promise<unknown> {
  const runtime = chromeObject()?.runtime;
  if (!runtime || typeof runtime.sendMessage !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (reply: unknown) => { if (!settled) { settled = true; clearTimeout(timer); resolve(reply); } };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      runtime.sendMessage!(EXTENSION_ID, message, (reply) => {
        // Reading lastError tells Chrome it was handled (no "Unchecked runtime.lastError" in the console).
        finish(runtime.lastError ? null : reply ?? null);
      });
    } catch {
      finish(null);
    }
  });
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";

export type ExtensionStatus = { installed: boolean; connected: boolean };

/**
 * `{ type: "interncalling:status" }`: installed only when the extension answers `installed: true`, and connected
 * only when it also answers `connected: true` (a missing or non-boolean value reads as disconnected). No answer,
 * lastError or a timeout reads as neither.
 */
export async function extensionStatus(): Promise<ExtensionStatus> {
  const reply = await send({ type: "interncalling:status" }, STATUS_TIMEOUT_MS);
  const installed = isObject(reply) && reply.installed === true;
  return { installed, connected: installed && reply.connected === true };
}

export type ConnectResult = { ok: true } | { ok: false; error: string };

/**
 * `{ type: "interncalling:connect", accessToken }`. Only the Supabase access token is sent, never the refresh
 * token or a password; it is never logged, stored or put in a URL. No answer reads as "not_installed".
 */
export async function extensionConnect(accessToken: string): Promise<ConnectResult> {
  const reply = await send({ type: "interncalling:connect", accessToken }, CONNECT_TIMEOUT_MS);
  if (!isObject(reply)) return { ok: false, error: "not_installed" };
  if (reply.ok === true) return { ok: true };
  return { ok: false, error: typeof reply.error === "string" ? reply.error : "unknown" };
}

/** Short like the status check: only sent after the account is gone, and nothing waits on the answer. */
export const DISCONNECT_TIMEOUT_MS = 1500;

/**
 * `{ type: "interncalling:disconnect" }`: tells the extension to forget the student (its saved details and token),
 * as after the account is deleted. No token is sent. Resolves true only when the extension answers `{ ok: true }`;
 * never rejects: no runtime, lastError (read, so Chrome logs nothing), an exception or no answer in time are false.
 */
export async function disconnectExtension(timeoutMs = DISCONNECT_TIMEOUT_MS): Promise<boolean> {
  const reply = await send({ type: "interncalling:disconnect" }, timeoutMs);
  return isObject(reply) && reply.ok === true;
}

/** What the student reads after a refused connect. The official link opens either way. */
export function connectErrorMessage(error: string) {
  if (error === "expired" || error === "unauthorized") return "Your session expired. Reload the page and try again.";
  if (error === "unavailable") return "The extension can't reach InternCalling right now. Try again later.";
  return "The extension couldn't get your details. You can still fill in the form yourself.";
}
