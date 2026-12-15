"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./button";

export type DrawerProps = {
  id?: string;
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Close when this media query matches, e.g. when desktop navigation becomes visible. */
  closeAt?: string;
  /** "sheet" rises from the bottom of the screen (mobile filters); the others open from the right. */
  size?: "navigation" | "detail" | "skills" | "sheet";
  keepMounted?: boolean;
  footer?: ReactNode;
};

/** Controlled native modal drawer; traps focus, handles Escape and restores focus. @example <Drawer open={open} onClose={close} title="Filters">...</Drawer> */
export function Drawer({ id, open, onClose, title, description, children, closeAt, size = "navigation", keepMounted = false, footer }: DrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const active = document.activeElement;
    const trigger = active instanceof HTMLElement && active !== document.body && active !== document.documentElement ? active : null;
    const previousOverflow = document.body.style.overflow;
    const query = closeAt ? window.matchMedia(closeAt) : null;
    if (query?.matches) { closeRef.current(); return; }
    dialog.showModal();
    document.body.style.overflow = "hidden";
    dialog.querySelector<HTMLButtonElement>("[data-drawer-close]")?.focus();
    const handleResize = () => { if (query?.matches) closeRef.current(); };
    query?.addEventListener("change", handleResize);
    return () => {
      query?.removeEventListener("change", handleResize);
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus();
      else document.getElementById("main-content")?.focus();
    };
  }, [open, closeAt]);

  return (
    <dialog ref={dialogRef} id={id} aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className={size === "sheet"
        ? "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none rounded-t-panel bg-surface p-0 text-foreground backdrop:bg-foreground/45 motion-safe:animate-sheet-up"
        : `fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full rounded-l-panel bg-surface p-0 text-foreground backdrop:bg-background/75 ${size === "skills" ? "max-w-none rounded-none sm:max-w-[460px] sm:rounded-l-panel" : size === "detail" ? "max-w-2xl" : "max-w-sm"}`}>
      <div className={`flex min-h-0 flex-col ${size === "sheet" ? "max-h-[85dvh]" : "h-full"}`}>
        <div className="flex shrink-0 items-start justify-between gap-4 p-5">
          <div><h2 id={titleId} className="section-title">{title}</h2>{description && <p id={descriptionId} className="mt-1 text-sm text-muted">{description}</p>}</div>
          <Button data-drawer-close variant="secondary" onClick={onClose} aria-label={`Close ${title}`}>{size === "skills" ? "\u00d7" : "Close"}</Button>
        </div>
        <div className={size === "skills" ? "flex min-h-0 flex-1 flex-col overflow-hidden [@media(max-height:400px)]:overflow-y-auto"
          : size === "detail" ? "flex min-h-0 flex-1 flex-col"
            : "min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"}>{(open || keepMounted) && children}</div>
        {footer && <div className="shrink-0 border-t border-border p-3">{footer}</div>}
      </div>
    </dialog>
  );
}
