/**
 * Profile pictures that Google and LinkedIn put in the Supabase user_metadata. Only these hosts are
 * accepted: next.config.ts allows exactly them for next/image, so an unexpected URL can never break the
 * page or load from elsewhere. Browser-safe; read on the server when the verified user is built.
 */
export const AVATAR_HOSTS = ["lh3.googleusercontent.com", "media.licdn.com"] as const;

/** `avatar_url`, then `picture`: the first https URL on an allowed host, or null. */
export function avatarFromMetadata(metadata: Record<string, unknown> | null | undefined): string | null {
  for (const key of ["avatar_url", "picture"]) {
    const value = metadata?.[key];
    if (typeof value !== "string" || value.length > 2048) continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && (AVATAR_HOSTS as readonly string[]).includes(url.hostname) && !url.username && !url.password && !url.port) return url.href;
    } catch { /* Not a URL: try the next key. */ }
  }
  return null;
}
