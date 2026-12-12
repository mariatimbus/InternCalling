/** File names for tailored documents: "CV - <Full name> - <Company> - <Job title>.pdf", used by the download links and the proxy. */
export type TailoredDocumentKind = "resume" | "cover-letter";

/** The longest name, ".pdf" included. */
export const MAX_DOCUMENT_FILENAME = 120;
const PREFIX: Record<TailoredDocumentKind, string> = { resume: "CV", "cover-letter": "Cover letter" };
const SEPARATOR = " - ";
const EXTENSION = ".pdf";

/** Keeps letters (with diacritics), digits, spaces and . _ -; anything else becomes a space, then spaces collapse. */
export function cleanFilenamePart(value: string | null | undefined): string {
  return (value ?? "").normalize("NFC").replace(/[^\p{L}\p{M}\p{N} ._-]/gu, " ").replace(/\s+/g, " ").trim()
    // A leading or trailing dot would hide the file or be dropped by some systems.
    .replace(/^[.\s]+|[.\s]+$/g, "");
}

/** Cuts to `length` characters without splitting a surrogate pair, and without a trailing space, dot or hyphen. */
function cut(value: string, length: number): string {
  return Array.from(value).slice(0, Math.max(0, length)).join("").replace(/[\s.-]+$/, "");
}

/**
 * The document's file name. A missing name, company or title drops its segment; the job title is shortened first so the
 * whole name stays within MAX_DOCUMENT_FILENAME. With nothing known it is "CV.pdf" (or "Cover letter.pdf").
 */
export function documentFileName({ kind = "resume", fullName, company, title }: {
  kind?: TailoredDocumentKind; fullName?: string | null; company?: string | null; title?: string | null;
}): string {
  const limit = MAX_DOCUMENT_FILENAME - EXTENSION.length;
  const head = [PREFIX[kind], cleanFilenamePart(fullName), cleanFilenamePart(company)].filter(Boolean);
  let job = cleanFilenamePart(title);
  const size = (parts: string[]) => Array.from(parts.join(SEPARATOR)).length;
  if (job && size([...head, job]) > limit) job = cut(job, limit - size(head) - SEPARATOR.length);
  const name = [...head, job].filter(Boolean);
  // A very long name or company: the title is gone, so shorten the whole name instead.
  return cut(name.join(SEPARATOR), limit) + EXTENSION;
}

/** RFC 5987 encoding for filename*: percent-encodes everything outside attr-char. */
function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());
}

/**
 * A Content-Disposition header with an ASCII filename for older clients and the exact UTF-8 name in filename* (RFC 6266/5987).
 * The name is cleaned again, so no quote, backslash or line break can reach the header.
 */
export function contentDisposition(filename: string, type: "inline" | "attachment" = "inline"): string {
  const base = cleanFilenamePart(filename.replace(/\.pdf$/i, "")) || "CV";
  const exact = base + EXTENSION;
  const ascii = (base.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "CV") + EXTENSION;
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(exact)}`;
}

/** The file name in a Content-Disposition header (filename* first), cleaned; null when there is none. */
export function filenameFromDisposition(header: string | null | undefined): string | null {
  if (!header) return null;
  let value: string | undefined;
  const extended = /filename\*\s*=\s*UTF-8''([^;\s]+)/i.exec(header);
  if (extended) { try { value = decodeURIComponent(extended[1]); } catch { value = undefined; } }
  value ??= /filename\s*=\s*"([^"]*)"/i.exec(header)?.[1];
  const base = cleanFilenamePart(value?.replace(/\.pdf$/i, ""));
  return base ? base + EXTENSION : null;
}
