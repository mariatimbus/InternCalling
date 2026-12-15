/**
 * The student's name. The saved profile `full_name` (editable in Profile) is the source of truth; the
 * account metadata name only prefills onboarding, mirroring the API's first-login rule: `full_name`
 * (email sign-up), else `name` (LinkedIn OIDC, Google). Browser-safe.
 */
const clean = (value: unknown): string => typeof value === "string" ? value.split(/\s+/).filter(Boolean).join(" ").slice(0, 255) : "";

/** The account's name from Supabase user_metadata, or null when there is none. */
export function metadataName(metadata: Record<string, unknown> | null | undefined): string | null {
  return clean(metadata?.full_name) || clean(metadata?.name) || null;
}

/** The saved profile name, or null when it is empty or missing. */
export function profileName(profile: { full_name?: string | null } | null | undefined): string | null {
  return clean(profile?.full_name) || null;
}

/** What to show for the account: the saved name, else the email address, else "". */
export function displayName(fullName: string | null | undefined, email: string | null | undefined): string {
  return clean(fullName) || email?.trim() || "";
}
