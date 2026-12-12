import "server-only";
import { cache } from "react";
import { getAccountState, type Account } from "@/lib/auth/account";
import { isProfileComplete } from "@/lib/onboarding";
import { profileName } from "@/lib/account-name";

/** What the public header and the landing page need to know: only the email, the saved name, the picture and whether onboarding is done reach the client. */
export type PublicViewer = { email: string | null; name: string | null; imageUrl: string | null; profileComplete: boolean };

/**
 * The one session check for public pages: the signed-in account (any "ready" state) and whether its profile is
 * complete, or null for a visitor, or when the account cannot be loaded. Cached per request.
 */
const readViewer = cache(async (): Promise<{ account: Account; complete: boolean } | null> => {
  const state = await getAccountState().catch(() => null);
  return state?.kind === "ready" ? { account: state, complete: isProfileComplete(state.profile) } : null;
});

/**
 * Who is looking at /companies: a signed-in student with a completed profile (the page renders in the
 * AppShell with their match), or null for everyone else, who gets the public page. An unfinished account
 * sees the public page too rather than being sent to onboarding: the directory is public content. Cached
 * per request, so the (companies) layout and its pages always agree.
 */
export const getCompanyViewer = cache(async (): Promise<Account | null> => {
  const viewer = await readViewer();
  return viewer?.complete ? viewer.account : null;
});

/**
 * The same check for the public header and the landing page: a completed account gets its avatar and
 * "Go to your jobs", an unfinished one its avatar and "Finish your profile", a visitor null (Sign in).
 */
export const getPublicViewer = cache(async (): Promise<PublicViewer | null> => {
  const viewer = await readViewer();
  return viewer && { email: viewer.account.user.emailAddress, name: profileName(viewer.account.profile), imageUrl: viewer.account.user.avatarUrl, profileComplete: viewer.complete };
});
