"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { deleteAccount, type DeleteAccountResult } from "@/app/(workspace)/settings/actions";
import { useAuthConfiguration } from "@/components/auth/auth-boundary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACCOUNT_DELETED_PATH, confirmsEmail } from "@/lib/account-deletion";
import { createBrowserSupabaseClient } from "@/lib/auth/supabase-browser";
import { disconnectExtension } from "@/lib/extension-disconnect";

const DELETED = ["Your profile and skills", "Your uploaded CVs", "Tailored CVs and cover letters", "Your applications and notes", "Your saved searches"];

export type DeleteAccountDependencies = {
  remove?: (confirmEmail: string) => Promise<DeleteAccountResult>;
  disconnect?: () => Promise<unknown>;
  signOut?: () => Promise<unknown>;
  navigate?: (path: string) => void;
};

/**
 * Settings -> Danger zone. A native modal dialog: focus starts on Cancel, Escape closes it, and the
 * final button stays disabled until the account email is typed. After the API deletes the account:
 * disconnect the extension, clear the local Supabase session, then leave for the home page.
 */
export function DeleteAccount({ email, remove = deleteAccount, disconnect = disconnectExtension, signOut, navigate }: { email: string | null } & DeleteAccountDependencies) {
  const config = useAuthConfiguration();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId(), descriptionId = useId();
  const matches = confirmsEmail(typed, email);

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    element.showModal();
    cancel.current?.focus();
    const opener = trigger.current;
    return () => { element.close(); opener?.focus(); };
  }, [open]);

  function close() {
    if (busy.current) return; // the request is running; the result decides what happens next
    setOpen(false); setTyped(""); setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!matches || busy.current) return;
    busy.current = true; setPending(true); setError("");
    const result = await remove(typed).catch((): DeleteAccountResult => ({ ok: false, error: "We couldn't reach InternCalling. Your account is still active; try again." }));
    if (!result.ok) {
      busy.current = false; setPending(false); setError(result.error);
      return;
    }
    // The account is gone: forget it in the extension (if installed), clear this browser's session, leave.
    await Promise.resolve().then(disconnect).catch(() => undefined);
    try {
      if (signOut) await signOut();
      else if (config) await createBrowserSupabaseClient(config).auth.signOut({ scope: "local" });
    } catch { /* The session cookies are for a deleted user; the API answers 401 to them anyway. */ }
    (navigate ?? ((path: string) => window.location.replace(path)))(ACCOUNT_DELETED_PATH);
  }

  return <section aria-labelledby="danger-zone-title" className="space-y-4 rounded-panel border border-danger-border p-5 sm:p-7">
    <h2 id="danger-zone-title" className="section-title">Danger zone</h2>
    <p className="reading-text">Delete your account and everything in it. This cannot be undone.</p>
    <Button ref={trigger} variant="secondary" onClick={() => setOpen(true)}>Delete account</Button>
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); close(); }}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-panel border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/45">
      {open && <form onSubmit={submit} className="space-y-4 p-5 sm:p-6">
        <h2 id={titleId} className="section-title">Delete your account?</h2>
        <div id={descriptionId} className="space-y-3">
          <p className="reading-text">This permanently deletes your InternCalling account and everything in it:</p>
          <ul className="list-disc space-y-1 ps-5 text-sm text-foreground">{DELETED.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="reading-text font-medium">This cannot be undone.</p>
        </div>
        {email ? <Input label={`Type ${email} to confirm`} type="email" autoComplete="off" spellCheck={false} value={typed}
          disabled={pending} onChange={(event) => setTyped(event.target.value)} />
          : <p className="text-sm text-muted">Your account has no email address, so it can&apos;t be confirmed here. Contact us to delete it.</p>}
        {error && <p role="alert" className="rounded-control border border-danger-border bg-danger-surface p-3 text-sm text-danger-foreground">{error}</p>}
        {pending && <p role="status" className="text-sm text-muted">Deleting your account…</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={cancel} variant="secondary" disabled={pending} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={!matches || pending}>{pending ? "Deleting…" : "Delete my account"}</Button>
        </div>
      </form>}
    </dialog>
  </section>;
}
