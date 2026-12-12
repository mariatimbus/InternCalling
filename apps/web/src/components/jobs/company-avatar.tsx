"use client";

import Image from "next/image";
import { useState } from "react";
import { CompanyMark } from "./company-mark";

type AvatarSize = "xs" | "sm" | "md" | "lg";
const frames: Record<AvatarSize, { pixels: number; className: string }> = {
  xs: { pixels: 32, className: "size-8 p-0.5" },
  sm: { pixels: 48, className: "size-12 p-1" },
  md: { pixels: 64, className: "size-16 p-1" },
  lg: { pixels: 80, className: "size-20 p-1.5" },
};
type AvatarProps = { companyName?: string; initials?: string; logoUrl?: string | null; size?: AvatarSize };

// No remote image origin is configured. Accept only app-served company logo assets.
const localLogo = /^\/company-logos\/(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i;

function CompanyLogo({ src, initials, size }: { src: string; initials: string; size: AvatarSize }) {
  const [failed, setFailed] = useState(false);
  const { pixels, className } = frames[size];
  if (failed) return <CompanyMark initials={initials} size={size} />;

  return <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-logo-surface ${className}`}>
    <Image src={src} alt="" width={pixels} height={pixels} sizes={`${pixels}px`} unoptimized className="size-full object-contain"
      onError={() => setFailed(true)} />
  </span>;
}

/** Decorative company avatar. Keep the company name visible beside it. */
export function CompanyAvatar({ companyName, initials, logoUrl, size = "md" }: AvatarProps) {
  const fallback = initials?.trim() || "–";
  if (!logoUrl || !localLogo.test(logoUrl)) return <CompanyMark initials={fallback} size={size} />;

  return <CompanyLogo key={JSON.stringify([companyName, fallback, logoUrl])} src={logoUrl} initials={fallback} size={size} />;
}
