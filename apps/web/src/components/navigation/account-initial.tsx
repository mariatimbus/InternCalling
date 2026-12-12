import { Icon } from "@/components/ui/icon";

/** First letter of the account email, upper-cased; empty when there is none. */
export const accountInitial = (email?: string | null) => email?.trim().charAt(0).toUpperCase() ?? "";

/**
 * The account mark used by the collapsed sidebar rail and the mobile Jobs header: the email's initial in a
 * pale-blue circle, or the account (profile) icon when no initial is available. Decorative; the caller names it.
 */
export function AccountInitial({ email }: { email?: string | null }) {
  const initial = accountInitial(email);
  return <span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-mark-surface text-xs font-semibold text-accent">
    {initial || <Icon name="profile" className="size-4" />}
  </span>;
}
