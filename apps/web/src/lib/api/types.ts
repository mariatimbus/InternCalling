export type DegreeLevel = "bachelor" | "master";
export type StudyYear = "first" | "second" | "third" | "fourth" | "fifth" | "sixth";
export type Profile = {
  study_year?: StudyYear | null; interests?: string[] | null;
  preferred_tech_domains?: string[] | null; preferred_locations?: string[] | null;
  remote_preferred?: boolean | null; open_to_relocation?: boolean;
  /** The student's name as they want it shown; "" when not given. Older API responses may omit it. */
  full_name?: string;
  id: string; user_id: string; degree_level: DegreeLevel | null;
  university: string | null; field_of_study: string | null;
  graduation_year: number | null; location: string | null;
  headline: string | null; bio: string | null; resume_url: string | null;
  /** Phone and links for application forms; null when not given. The API stores links as https. */
  phone?: string | null; linkedin_url?: string | null; github_url?: string | null; website_url?: string | null;
  created_at: string; updated_at: string;
};
export type Skill = { id: string; name: string };
export type Opportunity = {
  id: string; title: string; description: string | null; organization: string | null;
  location: string | null; url: string; deadline: string | null; posted_at: string | null;
  opportunity_type: string; is_active: boolean; skills: Skill[]; source: string; company_domain?: string | null;
  degree_level?: "bachelor" | "master" | "both" | null; study_year?: number[] | null;
  /** ISO 3166-1 alpha-2 code, city and remote flag as the API sends them; unknown values are null. */
  country?: string | null; city?: string | null; is_remote?: boolean;
};
export type OpportunityPage = { items: Opportunity[]; page: number; page_size: number; total: number };
/** Active postings per type and ISO country code; types and countries with none are left out. */
export type OpportunityCounts = { types: Record<string, number>; countries: Record<string, number>; remote: number };
/** One employer from GET /api/v1/opportunities/organizations: `roles` equals the list total for `organization=<name>`. */
export type OrganizationSummary = {
  name: string; roles: number;
  /** ISO 3166-1 alpha-2 codes and city names, most postings first. */
  countries: string[]; cities: string[];
  latest_posted_at: string | null;
  /** The employer's verified website domain (for its logo), or null. */
  company_domain: string | null;
};
export type Match = {
  score: number;
  eligibility: "eligible" | "possibly_eligible" | "not_eligible" | "unknown";
  components: Partial<Record<"skills" | "field_fit" | "languages" | "experience" | "eligibility" | "location" | "interests" | "recency" | "ai", number>>;
  reasons: string[];
  requirements?: MatchRequirement[];
};
/** One thing the posting asks for, checked against the profile (see the API's matching docs). */
export type MatchRequirement = {
  key: "skills" | "field_fit" | "languages" | "experience" | "eligibility" | "location";
  label: string; status: "met" | "partial" | "missing"; summary: string;
  matched: string[]; missing: string[]; weight: number; earned: number;
};
export type Application = {
  id: string; opportunity_id: string; status: "saved" | "applied" | "interview" | "offer" | "rejected";
  notes: string | null; applied_at: string | null; updated_at: string;
  created_at: string;
  opportunity: Pick<Opportunity, "id" | "title" | "organization" | "deadline" | "opportunity_type">;
};

/** Validate the fields used for access decisions before trusting an API profile. */
export function isProfile(value: unknown): value is Profile {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return typeof p.id === "string" && typeof p.user_id === "string"
    && (p.degree_level === null || p.degree_level === "bachelor" || p.degree_level === "master")
    && ["headline", "bio", "resume_url", "university", "field_of_study", "location"].every((key) => p[key] === null || typeof p[key] === "string")
    && (p.full_name === undefined || typeof p.full_name === "string")
    && ["phone", "linkedin_url", "github_url", "website_url"].every((key) => p[key] === undefined || p[key] === null || typeof p[key] === "string")
    && ["created_at", "updated_at"].every((key) => typeof p[key] === "string" && Number.isFinite(Date.parse(p[key] as string)))
    && (p.graduation_year === null || (Number.isInteger(p.graduation_year) && Number(p.graduation_year) >= 1900 && Number(p.graduation_year) <= 2100));
}

export type Eligibility = { status: Match["eligibility"]; reasons: { rule: string; status: Match["eligibility"]; reason: string }[] };
export type Recommendation = { opportunity: Opportunity; match: Match; eligibility: Eligibility };
export type RecommendationPage = { items: Recommendation[]; page: number; page_size: number; total: number };
