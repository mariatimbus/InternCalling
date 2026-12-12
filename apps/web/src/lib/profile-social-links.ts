export type SocialLinks = { linkedin: string; github: string };

const hosts = { linkedin: "linkedin.com", github: "github.com" } as const;

export function validSocialLink(value: string, service: keyof SocialLinks): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && [hosts[service], `www.${hosts[service]}`].includes(url.hostname)
      && !!url.pathname.replaceAll("/", "") && !url.username && !url.password && !url.port && value.length <= 512;
  } catch { return false; }
}

export function socialLinksFromMetadata(metadata: Record<string, unknown> | undefined): SocialLinks {
  const linkedin = metadata?.profile_linkedin_url;
  const github = metadata?.profile_github_url;
  return {
    linkedin: typeof linkedin === "string" && validSocialLink(linkedin, "linkedin") ? linkedin : "",
    github: typeof github === "string" && validSocialLink(github, "github") ? github : "",
  };
}

/** LinkedIn path prefixes before the name: /in/ana-pop, /company/acme, /school/tu-delft, /pub/ana-pop. */
const LINKEDIN_PREFIXES = new Set(["in", "company", "school", "pub", "showcase"]);

/**
 * The short name shown for a profile link: the username from the URL ("ana-pop" for
 * https://www.linkedin.com/in/ana-pop/?trk=x, "anapop" for github.com/anapop), or the domain without "www."
 * when none can be read. Accepts a missing protocol, "www.", a trailing slash, query strings and fragments.
 */
export function socialHandle(value: string, service: keyof SocialLinks): string {
  const raw = value.trim();
  let url: URL;
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : "https://" + raw); } catch { return raw; }
  const domain = url.hostname.replace(/^www\./i, "");
  const parts = url.pathname.split("/").filter(Boolean).map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  const name = service === "linkedin" ? (LINKEDIN_PREFIXES.has(parts[0]?.toLowerCase() ?? "") ? parts[1] : undefined) : parts[0];
  return name?.trim() || domain || raw;
}
