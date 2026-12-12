"use client";
import { useActionState } from "react";
import { signOut } from "@/app/auth/actions";
import type { ActionState } from "@/lib/auth/action-state";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { createBrowserSupabaseClient } from "@/lib/auth/supabase-browser";
import { useAuthConfiguration } from "./auth-boundary";
/** Same sign-out action in both forms; `compact` is the icon-only button for the collapsed sidebar rail, with its tooltip classes. */
export function SignOutButton({ compact }: { compact?: { className: string; labelClassName: string } } = {}) {
  const config = useAuthConfiguration();
  const [state, action, pending] = useActionState(async (): Promise<ActionState> => {
    if (config) {
      try {
        // The browser SDK removes its cookies and broadcasts sign-out to other tabs.
        const { error } = await createBrowserSupabaseClient(config).auth.signOut({ scope: "local" });
        if (error) return { error: "We could not sign you out. Check your connection and try again." };
      } catch { return { error: "We could not sign you out. Check your connection and try again." }; }
    }
    return signOut();
  }, {} as ActionState);
  const label = pending ? "Signing out…" : "Sign out";
  if (compact) return <form action={action} className="relative">
    <button type="submit" disabled={pending} aria-label={label} className={compact.className}>
      <Icon name="sign-out" className="opacity-75" /><span aria-hidden="true" className={compact.labelClassName}>{label}</span>
    </button>
    {state.error && <p role="alert" className="absolute bottom-0 left-full z-40 ml-3 w-56 rounded-card border border-border bg-surface p-3 text-xs leading-5 text-foreground">{state.error}</p>}
  </form>;
  return <form action={action}><Button type="submit" variant="ghost" disabled={pending}>{label}</Button>{state.error && <p role="alert" className="mt-2 text-xs leading-5">{state.error}</p>}</form>;
}
