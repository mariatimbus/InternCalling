const sizes = { xs: "size-8 text-xs", sm: "size-12 text-sm", md: "size-16 text-lg", lg: "size-20 text-2xl" };

/** Text-based company identity for listings without a supplied logo. No external logo requests. */
export function CompanyMark({ initials, size = "md" }: { initials: string; size?: "xs" | "sm" | "md" | "lg" }) {
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-mark-surface font-semibold tracking-tight text-accent ${sizes[size]}`}>
      {initials}
    </span>
  );
}
