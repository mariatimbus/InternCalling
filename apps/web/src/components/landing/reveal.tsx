"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { revealOnScroll } from "@/lib/reveal";

/** A list or grid whose direct children fade and rise in turn the first time it scrolls into view (see lib/reveal). */
export function Reveal({ as: Tag = "div", className = "", children }: { as?: "div" | "ol"; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement & HTMLOListElement>(null);
  useEffect(() => {
    const element = ref.current;
    return element ? revealOnScroll(element) : undefined;
  }, []);
  return <Tag ref={ref} className={`reveal-group ${className}`}>{children}</Tag>;
}
