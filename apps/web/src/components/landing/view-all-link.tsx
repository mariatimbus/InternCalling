import Link from "next/link";
import { Icon } from "@/components/ui/icon";

/** Outlined pill with the real total and an arrow; fills with the primary color on hover. */
export function ViewAllLink({ total }: { total: number }) {
  return <Link href="/explore" className="group inline-flex min-h-11.5 items-center gap-2 rounded-full border border-border bg-surface ps-4.5 pe-2 text-[0.9375rem] font-semibold text-foreground hover:border-primary hover:bg-primary hover:text-on-primary motion-safe:transition-colors motion-safe:duration-200">
    View all{" "}
    <span className="rounded-full bg-primary/10 px-2.25 py-0.5 text-[0.8125rem] text-accent tabular-nums group-hover:bg-on-primary/20 group-hover:text-on-primary motion-safe:transition-colors motion-safe:duration-200">{total}</span>
    {" "}opportunities
    <span aria-hidden="true" className="flex size-7.5 items-center justify-center rounded-full bg-primary text-on-primary group-hover:bg-on-primary group-hover:text-accent motion-safe:transition-[translate,background-color,color] motion-safe:duration-200 motion-safe:group-hover:translate-x-[3px]">
      <Icon name="arrow" className="size-3.5" strokeWidth={2.6} />
    </span>
  </Link>;
}
