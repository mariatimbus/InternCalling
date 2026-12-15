"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";

/** First letter of the saved full name, else of the account email, upper-cased; empty when there is neither. */
export const accountInitial = (email?: string | null, name?: string | null) => (name?.trim() || email?.trim() || "").charAt(0).toUpperCase();

const sizes = { sm: { box: "size-7 text-xs", icon: "size-4", px: 28 }, md: { box: "size-9 text-sm", icon: "size-5", px: 36 } } as const;

/**
 * The account mark: the Google or LinkedIn profile picture (`imageUrl`, from user_metadata), else the
 * initial of the saved full name (`name`), or of the email, in a pale-blue circle, else the profile icon. A picture that fails to load falls back to
 * the initial. Decorative (aria-hidden); the caller names it, e.g. a "Your profile" link.
 */
export function AccountAvatar({ email, name, imageUrl, size = "sm" }: { email?: string | null; name?: string | null; imageUrl?: string | null; size?: keyof typeof sizes }) {
  const [failed, setFailed] = useState<string | null>(null);
  const { box, icon, px } = sizes[size];
  const initial = accountInitial(email, name);
  const picture = imageUrl && failed !== imageUrl ? imageUrl : null;
  return <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-mark-surface font-semibold text-accent ${box}`}>
    {picture
      // no-referrer: Google serves profile pictures more reliably without a referrer.
      ? <Image src={picture} alt="" width={px} height={px} sizes={`${px}px`} referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailed(picture)} />
      : initial || <Icon name="profile" className={icon} />}
  </span>;
}

/**
 * The avatar as a 44px link to /profile, named "Your profile", with a small tooltip under it on hover and
 * keyboard focus. Used on Jobs (every width) and in the public header for a signed-in student.
 */
export function ProfileAvatarLink({ email, name, imageUrl }: { email?: string | null; name?: string | null; imageUrl?: string | null }) {
  return <Link href="/profile" aria-label="Your profile"
    className="group relative inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-elevated motion-safe:transition-colors">
    <AccountAvatar email={email} name={name} imageUrl={imageUrl} size="md" />
    <span aria-hidden="true" className="pointer-events-none absolute top-full left-1/2 z-40 mt-1.5 -translate-x-1/2 rounded-control bg-foreground px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-surface opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 motion-safe:transition-opacity">Your profile</span>
  </Link>;
}
