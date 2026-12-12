import Link from "next/link";
import { fieldControl } from "@/components/ui/field";
import { Flag } from "@/components/ui/flag";
import { Icon } from "@/components/ui/icon";
import type { FilterPill } from "@/lib/explore-filters";

const pillBase = "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium motion-safe:transition-colors motion-safe:duration-200";
const pillIdle = "border-border bg-surface text-foreground hover:border-primary";
const pillCurrent = "border-primary bg-primary text-on-primary hover:bg-primary-hover";

/** A filter pill is a plain link (works without JavaScript); the selected one carries aria-current and clears its filter. Shared by Explore and Companies. */
export function Pill({ pill }: { pill: FilterPill }) {
  return <Link href={pill.href} prefetch={false} aria-current={pill.current ? "true" : undefined} className={`${pillBase} ${pill.current ? pillCurrent : pillIdle}`}>
    <Flag code={pill.flag} />
    {pill.label}
    {pill.n !== null && <span className={`tabular-nums text-xs ${pill.current ? "text-on-primary" : "text-muted"}`}>{pill.n}</span>}
  </Link>;
}

/** Search field with a leading icon and a screen-reader label, for GET forms. */
export function SearchInput({ id, defaultValue, label = "Search opportunities", placeholder = "Role, company or skill", maxLength = 200 }: {
  id: string; defaultValue: string; label?: string; placeholder?: string; maxLength?: number;
}) {
  return <div className="relative min-w-0 flex-1">
    <label htmlFor={id} className="sr-only">{label}</label>
    <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
    <input id={id} name="q" type="search" placeholder={placeholder} maxLength={maxLength} defaultValue={defaultValue} className={`${fieldControl} ps-9`} />
  </div>;
}
