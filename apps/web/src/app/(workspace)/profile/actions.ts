"use server";

import { revalidatePath } from "next/cache";
import { getAccountState } from "@/lib/auth/account";
import { ApiError } from "@/lib/api/client";
import { isProfile } from "@/lib/api/types";
import { validateProfilePatch, type ProfileSaveResult } from "@/lib/profile-edit";
import { contactFieldErrors, isContactField, validateContactPatch } from "@/lib/profile-contact";

/** Profile fields and the contact fields (phone and links) in one PATCH; nothing is written to account metadata. */
export async function saveProfile(changes: unknown): Promise<ProfileSaveResult> {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return { error: "The profile changes could not be read. Reload the page and try again." };
  const entries = Object.entries(changes);
  const validated = validateProfilePatch(Object.fromEntries(entries.filter(([key]) => !isContactField(key))));
  if (!validated.patch) return validated;
  const contact = validateContactPatch(Object.fromEntries(entries.filter(([key]) => isContactField(key))));
  if (contact.fields) return { error: "Review the highlighted fields and try again.", fields: contact.fields };
  const account = await getAccountState();
  if (account.kind === "guest" || account.kind === "not-configured") return { error: "Your session has ended. Sign in again, then retry your changes." };
  if (account.kind !== "ready") return { error: "We could not load your saved profile. Check your connection and try Save again. Your edits are still here." };
  const saved = account.profile as unknown as Record<string, unknown>;
  // A cleared contact field is sent as "", which the API stores as null: nothing to send when it is already empty.
  const patch = Object.fromEntries(Object.entries({ ...validated.patch, ...contact.patch })
    .filter(([key, value]) => value !== saved[key] && !(isContactField(key) && value === "" && !saved[key])));
  if (!Object.keys(patch).length) {
    // Reconciliation can confirm a write from another tab or an earlier unconfirmed response.
    revalidatePath("/profile"); revalidatePath("/jobs");
    return { profile: account.profile, success: "No changes to save." };
  }
  let persisted: unknown;
  try {
    persisted = await account.api.request<unknown>("/api/v1/profile", { method: "PATCH", body: patch });
    if (!isProfile(persisted) || persisted.user_id !== account.user.id || persisted.id !== account.profile.id) throw new ApiError(502, "invalid_profile");
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 0;
    const fields = contactFieldErrors(error instanceof ApiError ? error.fields : []);
    if (status === 422 && Object.keys(fields).length) return { error: "Review the highlighted fields and try again. Your edits are still here.", fields };
    return { error: status === 401 ? "Your session could not be verified. Sign in again before retrying. Your edits are still here."
      : status === 403 ? "This account cannot update the profile. Sign in with the correct account before retrying."
      : status === 422 ? "Some changes were not accepted. Check the field lengths, degree level and graduation year, then try Save again."
      : status === 429 ? "Too many requests. Wait before trying Save again. Your edits are still here."
      : "We could not confirm your profile was saved. Check your connection and try Save again. Your edits are still here." };
  }
  revalidatePath("/profile");
  revalidatePath("/jobs");
  return { profile: persisted, success: "Profile saved." };
}

/** Open to moving abroad: postings outside the student's places stop counting against them. */
export async function saveRelocation(open: unknown): Promise<{ open?: boolean; error?: string }> {
  if (typeof open !== "boolean") return { error: "The choice could not be read. Reload the page and try again." };
  const account = await getAccountState();
  if (account.kind !== "ready") return { error: "Your session has ended. Sign in again, then retry." };
  try {
    const persisted = await account.api.request<unknown>("/api/v1/profile", { method: "PATCH", body: { open_to_relocation: open } });
    if (!isProfile(persisted) || persisted.user_id !== account.user.id) throw new ApiError(502, "invalid_profile");
    revalidatePath("/profile"); revalidatePath("/jobs"); revalidatePath("/early-careers");
    return { open: persisted.open_to_relocation === true };
  } catch {
    return { error: "We could not save this choice. Check your connection and try again." };
  }
}
