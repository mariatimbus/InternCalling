import type { ReactNode } from "react";
import { contactDraft, contactHref, linkHandle, type ContactProfile, type LegacyLinks } from "@/lib/profile-contact";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

type LinkKind = "linkedin" | "github" | "website";
const names: Record<LinkKind, string> = { linkedin: "LinkedIn", github: "GitHub", website: "Website" };
const icons: Record<"phone" | LinkKind, ReactNode> = {
  phone: <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z" /></svg>,
  linkedin: <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-5 shrink-0"><path d="M20.4 2H3.6C2.7 2 2 2.7 2 3.6v16.8c0 .9.7 1.6 1.6 1.6h16.8c.9 0 1.6-.7 1.6-1.6V3.6c0-.9-.7-1.6-1.6-1.6ZM8 18.5H5V9h3v9.5ZM6.5 7.7a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Zm12 10.8h-3v-4.6c0-1.1 0-2.5-1.5-2.5s-1.8 1.2-1.8 2.4v4.7h-3V9h2.9v1.3c.4-.8 1.4-1.5 2.8-1.5 3 0 3.6 1.9 3.6 4.3v5.4Z" /></svg>,
  github: <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="size-5 shrink-0"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>,
  website: <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-5 shrink-0"><circle cx="12" cy="12" r="9.5" /><path d="M2.5 12h19M12 2.5c2.5 2.6 3.8 5.8 3.8 9.5s-1.3 6.9-3.8 9.5c-2.5-2.6-3.8-5.8-3.8-9.5S9.5 5.1 12 2.5Z" /></svg>,
};

/**
 * "LinkedIn · ana-pop" on one line (a website shows its domain): the name is truncated with an ellipsis rather than broken,
 * the full URL stays in href and in the hover title, and screen readers hear "LinkedIn, ana-pop, opens an external site in a new tab".
 */
export function ContactLink({ kind, href }: { kind: LinkKind; href: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" title={href}
    className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap hover:text-primary">
    <span className="shrink-0">{names[kind]}</span>
    <span aria-hidden="true" className="shrink-0 text-muted">·</span><span className="sr-only">,</span>
    <span className="min-w-0 truncate underline underline-offset-2">{linkHandle(href, kind)}</span>
    <span className="sr-only">, opens an external site in a new tab</span>
  </a>;
}

/** Read-only card in the profile column; Edit opens the profile form at the phone field. Values come from the profile. */
export function ProfileContactLinks({ profile, legacyLinks, onEdit }: { profile: ContactProfile; legacyLinks?: LegacyLinks; onEdit: () => void }) {
  const saved = contactDraft(profile, legacyLinks);
  const phone = contactHref("phone", saved.phone);
  const links = ([["linkedin", contactHref("linkedin_url", saved.linkedin_url)], ["github", contactHref("github_url", saved.github_url)], ["website", contactHref("website_url", saved.website_url)]] as const);
  return <section className="rounded-card bg-card px-5 py-5 sm:px-6" aria-labelledby="profile-contact-title">
    <div className="flex items-center justify-between gap-3"><h2 id="profile-contact-title" className="card-title">Contact &amp; links</h2><Button variant="ghost" size="sm" onClick={onEdit} aria-label="Edit contact and links"><Icon name="pencil" className="size-4" />Edit</Button></div>
    <ul className="mt-4 space-y-3 text-sm text-foreground">
      <li className="flex min-w-0 items-center gap-3">{icons.phone}{phone ? <a href={phone} className="min-w-0 truncate underline underline-offset-2 hover:text-primary"><span className="sr-only">Phone, </span>{saved.phone}</a> : <span className="text-muted">Add your phone number</span>}</li>
      {links.map(([kind, href]) => <li key={kind} className="flex min-w-0 items-center gap-3">{icons[kind]}{href ? <ContactLink kind={kind} href={href} /> : <span className="text-muted">{kind === "website" ? "Add a website (optional)" : `Add your ${names[kind]} profile`}</span>}</li>)}
    </ul>
  </section>;
}
