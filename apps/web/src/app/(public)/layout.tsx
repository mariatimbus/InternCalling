import Link from "next/link";
import { BrandLogo } from "@/components/brand/brand-logo";

/** The 80rem column with responsive gutters; public-grid in globals.css mirrors these values for <main>. */
const container = "mx-auto w-full max-w-7xl px-6 sm:px-10 lg:px-14";

export default function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-svh flex-col">
      <div className={container}>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line py-5">
        <Link href="/" aria-label="InternCalling home" className="rounded-control"><BrandLogo /></Link>
        <nav aria-label="Main navigation" className="flex items-center gap-3 text-sm sm:gap-6">
          <Link href="/" className="hidden min-h-11 items-center rounded-control text-muted hover:text-foreground sm:inline-flex">Home</Link>
          <Link href="/explore" className="inline-flex min-h-11 items-center rounded-control text-muted hover:text-foreground">Explore</Link>
          <Link href="/sign-in" className="inline-flex min-h-11 items-center text-muted hover:text-foreground">Sign in</Link>
          <Link href="/jobs" className="hidden min-h-11 items-center rounded-control bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover sm:inline-flex">Open workspace</Link>
        </nav>
      </header>
      </div>
      {/* Pages keep the header's column by default; a child with full-bleed spans the full width. */}
      <main id="main-content" tabIndex={-1} className="public-grid flex-1">{children}</main>
      <div className={container}>
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-line py-6 text-xs text-muted"><span>Made for students. Built around possibility.</span><span>InternCalling — European tech internships</span></footer>
      </div>
    </div>
  );
}
