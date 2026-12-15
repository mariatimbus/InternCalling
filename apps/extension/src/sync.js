/*
 * Reads the student's details from InternCalling instead of the popup form.
 *
 * The InternCalling site (and only it, see externally_connectable in manifest.json)
 * hands the extension the signed-in student's Supabase access token. The extension
 * then reads GET /api/v1/auth/me and GET /api/v1/profile from the InternCalling API
 * and saves the details the forms ask for in chrome.storage.local, where the fill
 * button reads them. It also downloads the student's active CV (the PDF on their
 * InternCalling profile, GET /api/v1/workspace/resume) so the fill button can
 * attach it to the CV field.
 *
 * Token rules:
 * - Only the short-lived access token, never a refresh token or a password.
 * - Kept in chrome.storage.session (memory only, gone when the browser closes),
 *   never in chrome.storage.local, never in a reply, never logged.
 * - Sent only to API_BASE, as "Authorization: Bearer ...".
 *
 * Pure functions with injected fetch and storage, so the Node tests run them as is.
 */
(function (root) {
  "use strict";

  const API_BASE = "https://interncalling-api.vercel.app";
  const SITE_ORIGINS = ["https://interncalling.vercel.app"];
  const TYPES = {
    connect: "interncalling:connect",
    disconnect: "interncalling:disconnect",
    status: "interncalling:status",
    sync: "interncalling:sync",
    erase: "interncalling:erase",
    save: "interncalling:save",
  };
  const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;
  const MAX_TOKEN = 8192;
  const EXPIRY_MARGIN_SECONDS = 30;
  const TIMEOUT_MS = 10000;
  const CV_TIMEOUT_MS = 30000;
  const MAX_CV_BYTES = 5 * 1024 * 1024; // the API's upload limit
  const PDF = "application/pdf";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /** The token's expiry (seconds since 1970) from its payload, or null if unreadable. */
  function tokenPayload(token) {
    if (typeof token !== "string" || token.length > MAX_TOKEN || !JWT.test(token)) return null;
    try {
      const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
      return payload && typeof payload === "object" ? payload : null;
    } catch {
      return null;
    }
  }

  function tokenExpiry(token) {
    const payload = tokenPayload(token);
    return payload && Number.isFinite(payload.exp) ? payload.exp : null;
  }

  /** The value when it is a credential-free https link on `host` (or a subdomain), else "". */
  function linkOn(value, host) {
    if (typeof value !== "string") return "";
    const link = value.trim();
    if (link.length > 255) return "";
    try {
      const url = new URL(link);
      const name = url.hostname.replace(/^www\./, "");
      const onHost = name === host || name.endsWith(`.${host}`);
      return url.protocol === "https:" && !url.username && !url.password && onHost ? link : "";
    } catch {
      return "";
    }
  }

  function usable(token, nowMs) {
    const exp = tokenExpiry(token);
    return exp !== null && exp - EXPIRY_MARGIN_SECONDS > nowMs / 1000;
  }

  /** "Ana Maria Pop" -> first "Ana", last "Maria Pop": forms ask for both. */
  function splitName(fullName) {
    const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
    return { firstName: parts[0] || "", lastName: parts.slice(1).join(" ") };
  }

  /** The extension profile (fields.js PROFILE_KEYS) from the two API answers. */
  function profileFromApi(user, profile) {
    const text = (value) => (value === null || value === undefined ? "" : String(value).trim());
    return {
      ...splitName(text(user && user.full_name) || text(profile && profile.full_name)),
      email: text(user && user.email),
      phone: text(profile && profile.phone),
      location: text(profile && profile.location),
      linkedin: text(profile && profile.linkedin_url),
      github: text(profile && profile.github_url),
      website: text(profile && profile.website_url),
      university: text(profile && profile.university),
      degree: text(profile && profile.field_of_study),
      graduation: text(profile && profile.graduation_year),
    };
  }

  class SyncError extends Error {
    constructor(code) {
      super(code);
      this.code = code;
    }
  }

  async function request(path, token, fetchImpl, { accept, timeout, read }) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), timeout);
    try {
      let response;
      try {
        response = await fetchImpl(API_BASE + path, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}`, Accept: accept },
          credentials: "omit",
          signal: controller ? controller.signal : undefined,
        });
      } catch {
        throw new SyncError("unavailable");
      }
      if (response.status === 401 || response.status === 403) throw new SyncError("unauthorized");
      if (!response.ok) throw new SyncError("unavailable");
      try {
        return await read(response);
      } catch {
        throw new SyncError("unavailable");
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function getJson(path, token, fetchImpl) {
    return request(path, token, fetchImpl, {
      accept: "application/json",
      timeout: TIMEOUT_MS,
      read: (response) => response.json(),
    });
  }

  function toBase64(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  /** "Ana Maria Pop" -> "Ana_Maria_Pop_CV.pdf"; letters, digits, - and _ only. */
  function cvFileName(details) {
    const name = [details.firstName, details.lastName]
      .join(" ")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9-]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return `${name || "CV"}${name ? "_CV" : ""}.pdf`;
  }

  /**
   * The active profile CV as { name, type, size, data (base64), uploadedAt }, or null
   * when the student has none. Only a PDF of at most 5 MiB that starts like a PDF.
   */
  async function fetchCv(token, details, fetchImpl) {
    const meta = await getJson("/api/v1/workspace/resume", token, fetchImpl);
    if (meta === null) return null;
    if (
      !meta ||
      !UUID.test(String(meta.id)) ||
      !Number.isInteger(meta.revision) ||
      meta.revision < 1 ||
      (meta.contentType && meta.contentType !== PDF) ||
      !(meta.sizeBytes > 0 && meta.sizeBytes <= MAX_CV_BYTES)
    ) {
      throw new SyncError("unavailable");
    }
    const bytes = await request(
      `/api/v1/workspace/resume/${meta.id}/file?revision=${meta.revision}`,
      token,
      fetchImpl,
      { accept: PDF, timeout: CV_TIMEOUT_MS, read: async (r) => new Uint8Array(await r.arrayBuffer()) }
    );
    const isPdf = bytes.length > 4 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";
    if (!isPdf || bytes.length > MAX_CV_BYTES) throw new SyncError("unavailable");
    return {
      name: cvFileName(details),
      type: PDF,
      size: bytes.length,
      data: toBase64(bytes),
      uploadedAt: typeof meta.uploadedAt === "string" ? meta.uploadedAt : null,
    };
  }

  // The details a form can use, the same keys a sync saves.
  const DETAIL_KEYS = Object.keys(profileFromApi(null, null));
  // Everything a sync writes to chrome.storage.local; Disconnect and Delete remove it.
  const SYNCED_KEYS = ["profile", "profileSource", "syncedAt", "cv", "typed", "synced", "account"];

  /** Read both endpoints with the token and save the details; the token goes to session. */
  // Every connect, sync and disconnect starts a new generation. A sync writes only while
  // its generation is still the latest, checked right before each write: a slow sync
  // that finishes after Disconnect, or after a newer connection, saves nothing.
  let generation = 0;

  async function syncWith(token, deps) {
    const mine = ++generation;
    const stillCurrent = () => {
      if (mine !== generation) throw new SyncError("cancelled");
    };
    if (!usable(token, deps.now())) throw new SyncError("expired");
    const user = await getJson("/api/v1/auth/me", token, deps.fetch);
    const profile = await getJson("/api/v1/profile", token, deps.fetch);
    const details = profileFromApi(user, profile);
    if (!details.email) throw new SyncError("unavailable");
    // An API without the link columns (production before the release that adds them):
    // the site saved LinkedIn and GitHub in the Supabase user metadata, which the token
    // carries (the API has just accepted it). Once the profile has the columns it is the
    // only source, so a link the student cleared there (null) stays cleared.
    const metadata = (tokenPayload(token) || {}).user_metadata || {};
    const hasColumn = (column) => Boolean(profile) && Object.hasOwn(profile, column);
    if (!hasColumn("linkedin_url")) details.linkedin = linkOn(metadata.profile_linkedin_url, "linkedin.com");
    if (!hasColumn("github_url")) details.github = linkOn(metadata.profile_github_url, "github.com");
    // Whose details these are. Another student's typed details and CV never carry over.
    const account = typeof (user && user.id) === "string" && user.id ? user.id : details.email;
    const before = await deps.local.get(["profile", "profileSource", "typed", "account"]);
    const sameAccount = before.account === account;
    // Details the student typed in the popup (``typed``, see save) fill what InternCalling
    // does not have (yet). A value only copied from an earlier sync is not typed: when
    // the site clears it, it stays cleared (review on #235). Before this version a profile
    // that was never synced was all typed by hand.
    let typed = before.typed || (before.profileSource !== "interncalling" && before.profile) || {};
    if (before.account && !sameAccount) typed = {};
    const synced = { ...details };
    const keep = {};
    for (const key of DETAIL_KEYS) {
      const value = typed[key];
      if (details[key] || typeof value !== "string" || !value.trim()) continue; // the site wins
      details[key] = value;
      keep[key] = value;
    }
    // The CV is a bonus: when it cannot be read, the details still sync and the CV
    // saved last time stays, but only if it is this student's. No CV on the profile
    // removes the saved one.
    let cv;
    try {
      cv = await fetchCv(token, details, deps.fetch);
    } catch {
      cv = undefined;
    }
    stillCurrent();
    await deps.local.set({
      profile: details,
      typed: keep,
      synced,
      account,
      profileSource: "interncalling",
      syncedAt: new Date(deps.now()).toISOString(),
    });
    if (cv) {
      stillCurrent();
      try {
        await deps.local.set({ cv });
      } catch {
        cv = undefined; // storage full: the details are saved, the CV is not
      }
    }
    stillCurrent();
    if (cv === null || (cv === undefined && !sameAccount)) await deps.local.remove("cv");
    stillCurrent();
    await deps.session.set({ token });
    return { ok: true, filled: Object.values(details).filter(Boolean).length, cv: Boolean(cv) };
  }

  async function forget(deps) {
    generation += 1; // before any await: a sync in flight can no longer write
    await deps.session.remove("token");
    const { profileSource } = await deps.local.get("profileSource");
    if (profileSource === "interncalling") {
      await deps.local.remove(SYNCED_KEYS);
    }
  }


  /** The popup's "Save": the student's own edit wins over a sync still in flight. */
  async function save(deps, input) {
    if (!input || typeof input !== "object") throw new SyncError("bad_request");
    const details = Object.fromEntries(
      DETAIL_KEYS.map((key) => [key, typeof input[key] === "string" ? input[key].trim().slice(0, 255) : ""])
    );
    if (!details.email) throw new SyncError("bad_request");
    generation += 1; // before any await, as in forget
    // Typed by hand: what differs from the last sync. A value the popup only shows
    // because a sync saved it is not typed, so clearing it on the site clears it here.
    const { synced } = await deps.local.get("synced");
    const typed = Object.fromEntries(
      DETAIL_KEYS.filter((key) => details[key] && details[key] !== (synced || {})[key]).map((key) => [key, details[key]])
    );
    await deps.local.set({ profile: details, typed });
  }

  /** The popup's "Delete my details": everything, typed or synced, and no sync may restore it. */
  async function erase(deps) {
    generation += 1; // before any await, as in forget
    await deps.session.remove("token");
    await deps.local.remove(SYNCED_KEYS);
  }

  async function status(deps) {
    const { profileSource, syncedAt } = await deps.local.get(["profileSource", "syncedAt"]);
    const connected = profileSource === "interncalling";
    return { ok: true, installed: true, version: deps.version, connected, syncedAt: connected ? syncedAt : null };
  }

  function originOf(sender) {
    if (sender && sender.origin) return sender.origin;
    try {
      return new URL(sender.url).origin;
    } catch {
      return "";
    }
  }

  function failure(error) {
    return { ok: false, error: error instanceof SyncError ? error.code : "unavailable" };
  }

  /** Messages from web pages: only the InternCalling site, and never a reply with the token. */
  async function handleExternal(message, sender, deps) {
    if (!SITE_ORIGINS.includes(originOf(sender))) return { ok: false, error: "forbidden" };
    const type = message && message.type;
    try {
      if (type === TYPES.status) return await status(deps);
      if (type === TYPES.disconnect) {
        await forget(deps);
        return { ok: true };
      }
      if (type === TYPES.connect) {
        if (tokenExpiry(message.accessToken) === null) return { ok: false, error: "bad_request" };
        return await syncWith(message.accessToken, deps);
      }
    } catch (error) {
      return failure(error);
    }
    return { ok: false, error: "bad_request" };
  }

  /** Messages from the popup: sync again with the token the site gave, while it lasts. */
  async function handleInternal(message, deps) {
    try {
      if (message && message.type === TYPES.sync) {
        const { token } = await deps.session.get("token");
        if (!token) return { ok: false, error: "expired" };
        return await syncWith(token, deps);
      }
      if (message && message.type === TYPES.disconnect) {
        await forget(deps);
        return { ok: true };
      }
      if (message && message.type === TYPES.save) {
        await save(deps, message.profile);
        return { ok: true };
      }
      if (message && message.type === TYPES.erase) {
        await erase(deps);
        return { ok: true };
      }
    } catch (error) {
      return failure(error);
    }
    return { ok: false, error: "bad_request" };
  }

  const api = {
    API_BASE,
    SITE_ORIGINS,
    TYPES,
    MAX_CV_BYTES,
    tokenExpiry,
    linkOn,
    splitName,
    cvFileName,
    profileFromApi,
    handleExternal,
    handleInternal,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InternCallingSync = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
