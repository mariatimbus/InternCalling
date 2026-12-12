import "server-only";
import { cache } from "react";
import { getAccountState, type Account } from "@/lib/auth/account";
import { isProfileComplete } from "@/lib/onboarding";

/**
 * Who is looking at /companies: a signed-in student with a completed profile (the page renders in the
 * AppShell with their match), or null for everyone else, who gets the public page. An unfinished account
 * sees the public page too rather than being sent to onboarding: the directory is public content. Cached
 * per request, so the (companies) layout and its pages always agree.
 */
export const getCompanyViewer = cache(async (): Promise<Account | null> => {
  const state = await getAccountState().catch(() => null);
  return state?.kind === "ready" && isProfileComplete(state.profile) ? state : null;
});
