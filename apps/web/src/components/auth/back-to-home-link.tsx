import Link from "next/link";
import { Icon } from "@/components/ui/icon";

/**
 * "Back to home" on the account pages: an outlined pill with a left arrow in a blue circle before the text,
 * mirroring the landing page's "View all" pill. On hover it fills with blue and the arrow slides 3px left
 * (motion-safe only).
 */
export function BackToHomeLink() {
  return <Link href="/" className="group inline-flex min-h-11.5 items-center gap-2 rounded-full border border-border bg-surface ps-2 pe-4.5 text-[0.9375rem] font-semibold text-foreground hover:border-primary hover:bg-primary hover:text-on-primary motion-safe:transition-colors motion-safe:duration-200">
    <span aria-hidden="true" className="flex size-7.5 items-center justify-center rounded-full bg-primary text-on-primary group-hover:bg-on-primary group-hover:text-accent motion-safe:transition-[translate,background-color,color] motion-safe:duration-200 motion-safe:group-hover:-translate-x-[3px]">
      <Icon name="arrow-left" className="size-3.5" strokeWidth={2.6} />
    </span>
    Back to home
  </Link>;
}
