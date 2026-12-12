"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ProfileAvatarLink } from "./account-avatar";

/** Mirrors PublicViewer from lib/company-viewer (server-only, so not imported here). */
export type PublicNavAccount = { email: string | null; name?: string | null; imageUrl: string | null; profileComplete: boolean };

const link = "inline-flex min-h-11 items-center rounded-control hover:text-foreground";

/**
 * The public header's links. The page's own link is marked aria-current="page"; on a page inside its
 * section (an opportunity under Explore, a company under Companies) it is marked aria-current="true".
 * A signed-in student (`account`) sees their avatar and "Go to your jobs" instead of Sign in and Open workspace;
 * with an unfinished profile the button is "Finish your profile", to onboarding.
 */
export function PublicNav({ account = null }: { account?: PublicNavAccount | null }) {
  const pathname = usePathname() ?? "/";
  const current = (href: string) => pathname === href ? "page" as const : pathname.startsWith(href + "/") ? "true" as const : undefined;
  const tone = (href: string) => current(href) ? "font-semibold text-accent" : "text-muted";
  // Wraps, right-aligned, on narrow screens: the signed-in pair (avatar and its button) does not fit one 320px row.
  return <nav aria-label="Main navigation" className="flex min-w-0 flex-wrap items-center justify-end gap-3 gap-y-2 text-sm sm:gap-6">
    <Link href="/" aria-current={current("/")} className={`hidden sm:inline-flex ${link} ${tone("/")}`}>Home</Link>
    <Link href="/explore" aria-current={current("/explore")} className={`${link} ${tone("/explore")}`}>Explore</Link>
    <Link href="/companies" aria-current={current("/companies")} className={`${link} ${tone("/companies")}`}>Companies</Link>
    {account ? <>
      <ProfileAvatarLink email={account.email} name={account.name ?? null} imageUrl={account.imageUrl} />
      {/* Visible at every width: for a signed-in student it is the way back to the workspace, or to onboarding (the header wraps on small screens). */}
      <Link href={account.profileComplete ? "/jobs" : "/onboarding"} className="inline-flex min-h-11 items-center rounded-control bg-primary px-4 py-2 font-medium whitespace-nowrap text-on-primary hover:bg-primary-hover">{account.profileComplete ? "Go to your jobs" : "Finish your profile"}</Link>
    </> : <>
      <Link href="/sign-in" aria-current={current("/sign-in")} className={`${link} ${tone("/sign-in")}`}>Sign in</Link>
      <Link href="/jobs" className="hidden min-h-11 items-center rounded-control bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover sm:inline-flex">Open workspace</Link>
    </>}
  </nav>;
}
