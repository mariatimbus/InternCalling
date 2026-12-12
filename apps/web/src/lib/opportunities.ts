import type { Opportunity } from "./api/types";
import type { JobSummary } from "@/components/jobs/job-card";
import { locationFlag, locationLabel } from "./location";

export const opportunityTypes = ["internship", "job", "research", "scholarship", "fellowship", "hackathon", "competition", "early_career", "open_source", "grant", "other"] as const;
export function opportunityTypeLabel(value: string) {
  return ({ internship: "Internship", job: "Job", research: "Research", scholarship: "Scholarship", fellowship: "Fellowship", hackathon: "Hackathon", competition: "Competition", early_career: "Early career", open_source: "Open source", grant: "Grant", other: "Opportunity" } as Record<string, string>)[value] ?? "Opportunity";
}
export function officialOpportunityUrl(value: string): string | null {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; } catch { return null; }
}
/** Shown, in muted text, wherever a posting's deadline is missing; the field is never hidden. */
export const NO_DEADLINE_LABEL = "No deadline stated";
/** Postings older than this many days (about six months) read "Hiring all year round" instead of their age. */
export const HIRING_ALL_YEAR_AFTER_DAYS = 183;
/** Whole days since posted_at (0 for future dates); undefined when the date is unknown. */
function daysSincePosted(value: string | null | undefined, now: number): number | undefined {
  if (!value) return;
  const time = new Date(/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(value) ? value + "Z" : value).getTime();
  if (!Number.isFinite(time)) return;
  return Math.max(0, Math.floor((now - time) / 86_400_000));
}
/** "Hiring all year round" once posted_at is older than HIRING_ALL_YEAR_AFTER_DAYS; undefined otherwise. */
export function hiringAllYearLabel(value: string | null | undefined, now = Date.now()): string | undefined {
  const days = daysSincePosted(value, now);
  if (days !== undefined && days > HIRING_ALL_YEAR_AFTER_DAYS) return "Hiring all year round";
}
/**
 * The complete posting label for cards: "Posted today", "Posted yesterday", "Posted 5 days ago",
 * "Posted 3 months ago", or "Hiring all year round" past the threshold; undefined when the date is unknown.
 */
export function postedLabel(value: string | null | undefined, now = Date.now()): string | undefined {
  const days = daysSincePosted(value, now);
  if (days === undefined) return;
  const hiring = hiringAllYearLabel(value, now);
  if (hiring) return hiring;
  if (days === 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  if (days < 60) return `Posted ${days} days ago`;
  return `Posted ${Math.floor(days / 30)} months ago`;
}
export function opportunitySummary(job: Pick<Opportunity, "id" | "title" | "organization" | "opportunity_type"> & Partial<Pick<Opportunity, "location" | "city" | "country" | "is_remote" | "skills" | "description" | "posted_at">>): JobSummary {
  const company = job.organization || "Organization not specified";
  return { id: job.id, title: job.title, company, initials: company.slice(0, 2).toUpperCase(), location: locationLabel(job), country: locationFlag(job) ?? "", workMode: null, duration: "", compensation: "", postedLabel: postedLabel(job.posted_at) ?? "", skills: job.skills?.map((skill) => skill.name) ?? [], matchScore: null, eligibility: "unknown", description: job.description ?? undefined, category: opportunityTypeLabel(job.opportunity_type) };
}
