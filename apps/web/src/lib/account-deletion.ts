/** Deleting the signed-in account (Settings -> Danger zone). Browser-safe helpers shared by the dialog and the action. */

/** Where the student lands after deleting the account; the home page shows the notice. */
export const ACCOUNT_DELETED_PATH = "/?account-deleted=1";
export const ACCOUNT_DELETED_NOTICE = "Your account was deleted.";

/** The typed confirmation matches the account email: trimmed, case-insensitive, as the API checks it. */
export function confirmsEmail(typed: string, email: string | null | undefined): boolean {
  const expected = (email ?? "").trim().toLowerCase();
  return expected.length > 0 && typed.trim().toLowerCase() === expected;
}

/** What the student reads when the API refuses or fails (it returns only a status to the web app). */
export function accountDeletionError(status: number): string {
  if (status === 422) return "That email doesn't match your account. Nothing was deleted.";
  if (status === 401 || status === 403) return "Your session has ended. Sign in again, then delete your account.";
  return "We couldn't finish deleting your account. It is still active, so you can try again in a moment.";
}
