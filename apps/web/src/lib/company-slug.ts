/**
 * Company identity shared by the company pages and every link to them (cards, detail view, landing band).
 * Browser-safe: no data access. lib/companies.ts groups the catalog with the same key and slug.
 */

/** Postings belong to one company when their organization matches after trim, whitespace and case. */
export function companyKey(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** "Société Générale" -> "societe-generale": lowercase, diacritics removed, every other run of characters -> "-". */
export function companySlug(name: string | null | undefined): string {
  return companyKey(name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
}

/**
 * The company page for an organization name, or null when the name gives no slug (no page to link to).
 * One address for everyone: /companies adapts to the session (see app/(companies)/layout.tsx).
 */
export function companyHref(name: string | null | undefined): string | null {
  const slug = companySlug(name);
  return slug ? `/companies/${slug}` : null;
}
