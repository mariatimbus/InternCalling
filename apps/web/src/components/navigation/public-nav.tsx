"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const link = "inline-flex min-h-11 items-center rounded-control hover:text-foreground";

/**
 * The public header's links. The page's own link is marked aria-current="page"; on a page inside its
 * section (an opportunity under Explore, a company under Companies) it is marked aria-current="true".
 */
export function PublicNav() {
  const pathname = usePathname() ?? "/";
  const current = (href: string) => pathname === href ? "page" as const : pathname.startsWith(href + "/") ? "true" as const : undefined;
  const tone = (href: string) => current(href) ? "font-semibold text-accent" : "text-muted";
  return <nav aria-label="Main navigation" className="flex items-center gap-3 text-sm sm:gap-6">
    <Link href="/" aria-current={current("/")} className={`hidden sm:inline-flex ${link} ${tone("/")}`}>Home</Link>
    <Link href="/explore" aria-current={current("/explore")} className={`${link} ${tone("/explore")}`}>Explore</Link>
    <Link href="/companies" aria-current={current("/companies")} className={`${link} ${tone("/companies")}`}>Companies</Link>
    <Link href="/sign-in" aria-current={current("/sign-in")} className={`${link} ${tone("/sign-in")}`}>Sign in</Link>
    <Link href="/jobs" className="hidden min-h-11 items-center rounded-control bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover sm:inline-flex">Open workspace</Link>
  </nav>;
}
