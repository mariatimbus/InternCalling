import Link from "next/link";
import { BrandLogo } from "@/components/brand/brand-logo";
import { PublicNav } from "@/components/navigation/public-nav";
import { getPublicViewer } from "@/lib/company-viewer";

/** The 80rem column with responsive gutters; public-grid in globals.css mirrors these values for <main>. */
const container = "mx-auto w-full max-w-7xl px-6 sm:px-10 lg:px-14";

export default async function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // The same per-request session check as /companies: a signed-in student gets their avatar and "Go to your jobs"
  // (or "Finish your profile") in the header instead of Sign in. Only the email, the picture and the onboarding flag leave the server.
  const account = await getPublicViewer();
  return (
    <div className="flex min-h-svh flex-col">
      <div className={container}>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line py-5">
        <Link href="/" aria-label="InternCalling home" className="rounded-control"><BrandLogo /></Link>
        <PublicNav account={account} />
      </header>
      </div>
      {/* Pages keep the header's column by default; a child with full-bleed spans the full width. */}
      <main id="main-content" tabIndex={-1} className="public-grid flex-1">{children}</main>
      <div className={container}>
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-line py-6 text-xs text-muted"><span>Made for students. Built around possibility.</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Small secondary links, as quiet as the footer text. Privacy is the extension's privacy policy (Chrome Web Store link). */}
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-4 gap-y-2"><Link href="/privacy" className="inline-flex min-h-6 items-center rounded-sm underline-offset-4 hover:text-foreground hover:underline">Privacy</Link><Link href="/extension" className="inline-flex min-h-6 items-center rounded-sm underline-offset-4 hover:text-foreground hover:underline">Browser extension</Link></nav>
          <span>InternCalling — European tech internships</span>
        </div>
      </footer>
      </div>
    </div>
  );
}
