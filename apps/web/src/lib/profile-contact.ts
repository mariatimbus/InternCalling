/** Phone and links for application forms, saved on the profile (PATCH /api/v1/profile). */
export const contactFields = ["phone", "linkedin_url", "github_url", "website_url"] as const;
export type ContactField = typeof contactFields[number];
export type ContactDraft = Record<ContactField, string>;
export type ContactErrors = Partial<Record<ContactField, string>>;
export type ContactPatch = Partial<Record<ContactField, string>>;
export type ContactProfile = Partial<Record<ContactField, string | null>>;

/** Required in the forms only: the API keeps all four optional. */
export const requiredContactFields: readonly ContactField[] = ["phone", "linkedin_url", "github_url"];
export const isContactField = (key: string): key is ContactField => contactFields.some((field) => field === key);

export const contactLabels: Record<ContactField, string> = { phone: "Phone", linkedin_url: "LinkedIn", github_url: "GitHub", website_url: "Website" };
export const contactHints: Record<ContactField, string> = {
  phone: "With the country code, such as +40 712 345 678.",
  linkedin_url: "Your profile link, such as linkedin.com/in/your-name.",
  github_url: "Your username or github.com/your-name.",
  website_url: "Optional. A portfolio or personal site.",
};
const missing: Record<ContactField, string> = {
  phone: "Enter your phone number.", linkedin_url: "Enter your LinkedIn profile.", github_url: "Enter your GitHub profile.", website_url: "",
};
/** One message per field, for a value the form or the API (422) did not accept. */
export const contactMessages: Record<ContactField, string> = {
  phone: "Enter a phone number with 6 to 15 digits. You can use +, spaces and - . ( ).",
  linkedin_url: "Enter a LinkedIn profile link, such as linkedin.com/in/your-name.",
  github_url: "Enter a GitHub username, or a link such as github.com/your-name.",
  website_url: "Enter a website address, such as your-name.dev. Links must use https.",
};

export type LegacyLinks = { linkedin: string; github: string };

/*
 * TODO(2026-12-16): remove legacyLinksFromMetadata and the `legacy` arguments below once Dalia has copied the
 * old metadata links into the profile columns in production (supabase/migrations/20261215120000_profile_links_from_metadata.sql).
 * Until then a student whose LinkedIn or GitHub is still only in user_metadata (profile_linkedin_url /
 * profile_github_url) sees it prefilled instead of losing it, and the next Save writes it to the profile.
 * This only reads the metadata; nothing writes those keys any more.
 */
export function legacyLinksFromMetadata(metadata: Record<string, unknown> | undefined): LegacyLinks {
  const read = (value: unknown, host: string) => typeof value === "string" && value.length <= 512 && contactHref(host === "linkedin.com" ? "linkedin_url" : "github_url", value) ? value.trim() : "";
  return { linkedin: read(metadata?.profile_linkedin_url, "linkedin.com"), github: read(metadata?.profile_github_url, "github.com") };
}

/** The form's starting values: the saved profile, with the old metadata links only where the profile has none. */
export function contactDraft(profile: ContactProfile, legacy?: LegacyLinks): ContactDraft {
  return {
    phone: profile.phone ?? "",
    linkedin_url: profile.linkedin_url || legacy?.linkedin || "",
    github_url: profile.github_url || legacy?.github || "",
    website_url: profile.website_url ?? "",
  };
}

const PHONE = /^\+?[0-9][0-9 ()./-]{4,30}$/;
const GITHUB_USER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const LINK_MAX = 255;

/** The parts of a link typed with or without https://, as the API reads them; null when the API would refuse it. */
function linkParts(value: string): { host: string; path: string } | null | undefined {
  if (value.length > LINK_MAX || /\s/.test(value)) return null;
  const scheme = /^([a-z][a-z\d+.-]*):\/\//i.exec(value)?.[1];
  if (scheme && scheme.toLowerCase() !== "https") return null;
  let url: URL;
  // A link the browser cannot parse is left to the API, so the form is never stricter than the server.
  try { url = new URL(scheme ? value : "https://" + value); } catch { return undefined; }
  if (!url.hostname.includes(".") || url.username || url.password || url.port) return null;
  return { host: url.hostname.toLowerCase(), path: url.pathname };
}

/** Mirrors the API's checks (schemas/profile.py) and is never stricter: what passes here may still get a 422. */
export function contactValueAccepted(field: ContactField, raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (field === "phone") {
    const phone = value.split(/\s+/).join(" "), digits = phone.replace(/\D/g, "").length;
    return PHONE.test(phone) && digits >= 6 && digits <= 15;
  }
  if (field === "github_url" && GITHUB_USER.test(value)) return true;
  const parts = linkParts(value);
  if (parts === undefined) return true;
  if (!parts) return false;
  if (field === "linkedin_url") return (parts.host === "linkedin.com" || parts.host.endsWith(".linkedin.com")) && parts.path.replaceAll("/", "") !== "";
  if (field === "github_url") return ["github.com", "www.github.com"].includes(parts.host) && GITHUB_USER.test(parts.path.replace(/^\/+|\/+$/g, ""));
  return true;
}

/** Form check before Save: the required fields (when asked) and values the API would refuse. */
export function validateContact(draft: ContactDraft, { required = true } = {}): ContactErrors {
  const errors: ContactErrors = {};
  for (const field of contactFields) {
    const value = draft[field].trim();
    if (!value) { if (required && requiredContactFields.includes(field)) errors[field] = missing[field]; }
    else if (!contactValueAccepted(field, value)) errors[field] = contactMessages[field];
  }
  return errors;
}

/** Only the fields that differ from the saved profile; a cleared field is sent as "" (the API clears it). */
export function changedContactFields(profile: ContactProfile, draft: ContactDraft): ContactPatch {
  const patch: ContactPatch = {};
  for (const field of contactFields) {
    const value = draft[field].trim();
    if (value !== (profile[field] ?? "")) patch[field] = value;
  }
  return patch;
}

/** Server-side reading of a contact patch: strings only, checked like the form, never required. */
export function validateContactPatch(value: Record<string, unknown>): { patch: ContactPatch; fields?: ContactErrors } {
  const patch: ContactPatch = {}, fields: ContactErrors = {};
  for (const field of contactFields) {
    if (!Object.hasOwn(value, field)) continue;
    const raw = value[field] ?? "";
    if (typeof raw !== "string" || !contactValueAccepted(field, raw)) fields[field] = contactMessages[field];
    else patch[field] = raw.trim();
  }
  return Object.keys(fields).length ? { patch, fields } : { patch };
}

/** Field messages for the fields an API 422 named (ApiError.fields). */
export function contactFieldErrors(names: readonly string[] | undefined): ContactErrors {
  return Object.fromEntries((names ?? []).filter(isContactField).map((field) => [field, contactMessages[field]]));
}

export function readContactForm(form: FormData): ContactDraft {
  return Object.fromEntries(contactFields.map((field) => [field, String(form.get(field) ?? "")])) as ContactDraft;
}

/** Where a saved value links to: tel: for the phone, https for the links (a bare GitHub username included); null when unsafe. */
export function contactHref(field: ContactField, raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (field === "phone") { const digits = value.replace(/[^\d+]/g, ""); return /^\+?\d{6,15}$/.test(digits) ? "tel:" + digits : null; }
  if (field === "github_url" && GITHUB_USER.test(value)) return "https://github.com/" + value;
  const parts = linkParts(value);
  if (!parts) return null;
  if (field === "linkedin_url" && !(parts.host === "linkedin.com" || parts.host.endsWith(".linkedin.com"))) return null;
  if (field === "github_url" && !["github.com", "www.github.com"].includes(parts.host)) return null;
  return new URL(/^https:\/\//i.test(value) ? value : "https://" + value).href;
}

/** LinkedIn path prefixes before the name: /in/ana-pop, /company/acme, /school/tu-delft, /pub/ana-pop. */
const LINKEDIN_PREFIXES = new Set(["in", "company", "school", "pub", "showcase"]);

/**
 * The short name shown for a link: the username ("ana-pop" for https://www.linkedin.com/in/ana-pop/?trk=x,
 * "anapop" for github.com/anapop), or the domain without "www." for a website or when no username can be read.
 * Accepts a missing protocol, "www.", a trailing slash, query strings and fragments.
 */
export function linkHandle(value: string, kind: "linkedin" | "github" | "website"): string {
  const raw = value.trim();
  let url: URL;
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : "https://" + raw); } catch { return raw; }
  const domain = url.hostname.replace(/^www\./i, "");
  if (kind === "website") return domain || raw;
  const parts = url.pathname.split("/").filter(Boolean).map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  const name = kind === "linkedin" ? (LINKEDIN_PREFIXES.has(parts[0]?.toLowerCase() ?? "") ? parts[1] : undefined) : parts[0];
  return name?.trim() || domain || raw;
}
