/** One placeholder card: three bars of decreasing width. Hidden from screen readers; pulses only with motion-safe. */
export function SkeletonCard({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`space-y-4 rounded-card border border-line bg-card p-5 motion-safe:animate-pulse ${className}`.trim()}><div className="h-4 w-2/3 rounded-control bg-border/40" /><div className="h-3 w-1/2 rounded-control bg-border/30" /><div className="h-3 w-1/3 rounded-control bg-border/30" /></div>;
}

/** Accessible list of placeholder cards. @example <LoadingSkeleton label="Loading internships" /> */
export function LoadingSkeleton({ label = "Loading jobs", count = 3 }: { label?: string; count?: number }) {
  const rows = Math.max(1, Math.min(8, Math.floor(count) || 1));
  return <div role="status" className="space-y-3"><span className="sr-only">{label}</span>{Array.from({ length: rows }, (_, index) => <SkeletonCard key={index} />)}</div>;
}

/**
 * Page-shaped placeholder for a route's loading.tsx: title and intro bars, an optional search bar and tabs,
 * then cards in a list or a grid. Static markup only (no requests); screen readers hear "Loading…".
 * @example <PageSkeleton className="mx-auto max-w-7xl px-5 py-7 sm:px-8" search tabs={3} />
 */
export function PageSkeleton({ className, search = false, tabs = 0, count = 3, grid = false }: { className?: string; search?: boolean; tabs?: number; count?: number; grid?: boolean }) {
  const cards = Math.max(1, Math.min(8, Math.floor(count) || 1));
  return <div role="status" aria-busy="true" className={className}>
    <span className="sr-only">Loading…</span>
    <div aria-hidden="true" className="motion-safe:animate-pulse">
      <div className="h-8 w-64 max-w-full rounded-control bg-border/40" />
      <div className="mt-3 h-4 w-full max-w-md rounded-control bg-border/30" />
      {search && <div className="mt-6 h-12 rounded-full border border-border bg-surface sm:h-13.5" />}
      {tabs > 0 && <div className="mt-6 flex flex-wrap gap-2">{Array.from({ length: Math.min(tabs, 8) }, (_, index) => <div key={index} className="h-9 w-24 rounded-full bg-border/30" />)}</div>}
    </div>
    <div className={grid ? "mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" : "mt-6 space-y-3"}>
      {Array.from({ length: cards }, (_, index) => <SkeletonCard key={index} />)}
    </div>
  </div>;
}
