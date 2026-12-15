/*
 * Reads the student's details from InternCalling instead of the popup form.
 *
 * The InternCalling site (and only it, see externally_connectable in manifest.json)
 * hands the extension the signed-in student's Supabase access token. The extension
 * then reads GET /api/v1/auth/me and GET /api/v1/profile from the InternCalling API
 * and saves the details the forms ask for in chrome.storage.local, where the fill
 * button reads them.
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

  /** The token's expiry (seconds since 1970) from its payload, or null if unreadable. */
  function tokenExpiry(token) {
    if (typeof token !== "string" || token.length > MAX_TOKEN || !JWT.test(token)) return null;
    try {
      const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
      return Number.isFinite(payload.exp) ? payload.exp : null;
    } catch {
      return null;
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

  async function getJson(path, token, fetchImpl) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
      response = await fetchImpl(API_BASE + path, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        credentials: "omit",
        signal: controller ? controller.signal : undefined,
      });
    } catch {
      throw new SyncError("unavailable");
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (response.status === 401 || response.status === 403) throw new SyncError("unauthorized");
    if (!response.ok) throw new SyncError("unavailable");
    try {
      return await response.json();
    } catch {
      throw new SyncError("unavailable");
    }
  }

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
    stillCurrent();
    await deps.local.set({
      profile: details,
      profileSource: "interncalling",
      syncedAt: new Date(deps.now()).toISOString(),
    });
    stillCurrent();
    await deps.session.set({ token });
    return { ok: true, filled: Object.values(details).filter(Boolean).length };
  }

  async function forget(deps) {
    generation += 1; // before any await: a sync in flight can no longer write
    await deps.session.remove("token");
    const { profileSource } = await deps.local.get("profileSource");
    if (profileSource === "interncalling") {
      await deps.local.remove(["profile", "profileSource", "syncedAt"]);
    }
  }

  // The details a form can use, the same keys a sync saves.
  const DETAIL_KEYS = Object.keys(profileFromApi(null, null));

  /** The popup's "Save": the student's own edit wins over a sync still in flight. */
  async function save(deps, input) {
    if (!input || typeof input !== "object") throw new SyncError("bad_request");
    const details = Object.fromEntries(
      DETAIL_KEYS.map((key) => [key, typeof input[key] === "string" ? input[key].trim().slice(0, 255) : ""])
    );
    if (!details.email) throw new SyncError("bad_request");
    generation += 1; // before any await, as in forget
    await deps.local.set({ profile: details });
  }

  /** The popup's "Delete my details": everything, typed or synced, and no sync may restore it. */
  async function erase(deps) {
    generation += 1; // before any await, as in forget
    await deps.session.remove("token");
    await deps.local.remove(["profile", "profileSource", "syncedAt"]);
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
    tokenExpiry,
    splitName,
    profileFromApi,
    handleExternal,
    handleInternal,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InternCallingSync = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
