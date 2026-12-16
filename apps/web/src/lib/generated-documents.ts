/** Tailored CVs and cover letters the student generated for jobs (API: /workspace/generated-documents). */
import type { TailoredDocumentKind } from "./document-filename";

export type GeneratedDocument = {
  id: string; kind: TailoredDocumentKind; title: string; organization: string; filename: string;
  opportunity_id: string | null; created_at: string; size_bytes: number;
};

/** Same-origin proxy path: the session cookie authenticates, so no token ever appears in a URL. */
export const GENERATED_DOCUMENTS_PATH = "/api/backend/workspace/generated-documents";
export const generatedKindLabel: Record<TailoredDocumentKind, string> = { resume: "CV", "cover-letter": "Cover letter" };
const UUID = /^[0-9a-fA-F-]{36}$/;

export function isGeneratedDocument(value: unknown): value is GeneratedDocument {
  const item = value as Partial<GeneratedDocument> | null;
  return !!item && typeof item.id === "string" && UUID.test(item.id) && (item.kind === "resume" || item.kind === "cover-letter")
    && typeof item.title === "string" && typeof item.organization === "string" && typeof item.filename === "string"
    && typeof item.created_at === "string" && Number.isFinite(Date.parse(item.created_at)) && typeof item.size_bytes === "number";
}

/** The student's documents, newest first (at most 100, as the API returns them). */
export async function listGeneratedDocuments(transport: typeof fetch = fetch, signal?: AbortSignal): Promise<GeneratedDocument[]> {
  const response = await transport(GENERATED_DOCUMENTS_PATH, { credentials: "same-origin", cache: "no-store", signal });
  if (!response.ok) throw new Error("generated_documents_unavailable");
  const value: unknown = await response.json();
  return Array.isArray(value) ? value.filter(isGeneratedDocument) : [];
}

/** The download link: the proxy answers with Content-Disposition: attachment and the stored file name. */
export function generatedDocumentHref(id: string): string {
  return `${GENERATED_DOCUMENTS_PATH}/${encodeURIComponent(id)}/pdf`;
}

/** Deletes one document. A document that is already gone counts as deleted. */
export async function deleteGeneratedDocument(id: string, transport: typeof fetch = fetch): Promise<void> {
  const response = await transport(`${GENERATED_DOCUMENTS_PATH}/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin", cache: "no-store" });
  if (response.ok || response.status === 404) return;
  let code = "upstream_error";
  try { code = (await response.json())?.error?.code ?? code; } catch { /* keep the generic code */ }
  throw new Error(code);
}

export function generatedDocumentError(code: string): string {
  return code === "unauthorized" ? "Sign in again to delete this document." : "This document could not be deleted. Try again.";
}
