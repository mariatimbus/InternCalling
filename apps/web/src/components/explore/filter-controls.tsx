import Link from "next/link";
import { Flag } from "@/components/ui/flag";
import type { FilterPill } from "@/lib/explore-filters";

const pillBase = "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium motion-safe:transition-colors motion-safe:duration-200";
const pillIdle = "border-border bg-surface text-foreground hover:border-primary";
const pillCurrent = "border-primary bg-primary text-on-primary hover:bg-primary-hover";

/** A filter pill is a plain link (works without JavaScript); the selected one carries aria-current and clears its filter. Shared by Explore and Companies; the search field is components/ui/search-bar. */
export function Pill({ pill }: { pill: FilterPill }) {
  return <Link href={pill.href} prefetch={false} aria-current={pill.current ? "true" : undefined} className={`${pillBase} ${pill.current ? pillCurrent : pillIdle}`}>
    <Flag code={pill.flag} />
    {pill.label}
    {pill.n !== null && <span className={`tabular-nums text-xs ${pill.current ? "text-on-primary" : "text-muted"}`}>{pill.n}</span>}
  </Link>;
}
