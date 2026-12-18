"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuthConfiguration } from "@/components/auth/auth-boundary";
import { Button } from "@/components/ui/button";
import { createBrowserSupabaseClient } from "@/lib/auth/supabase-browser";
import { connectErrorMessage, extensionCanFill, extensionConnect, extensionStatus, extensionSupportedHere } from "@/lib/extension";

type Phase = "off" | "installed" | "missing";
const HINT = "On the application page, click Fill with InternCalling.";

/**
 * Wraps the official link (`children`) and, for a signed-in student on the live site in Chrome, offers the
 * InternCalling Autofill extension next to it when the link is a Greenhouse, Lever or Ashby form. Nothing
 * extension-related renders in other browsers, on other origins, for visitors or for other application sites.
 */
export function ExtensionAutofill({ officialUrl, children }: { officialUrl: string; children: ReactNode }) {
  // Only the workspace provides the auth configuration, so its presence means a signed-in student.
  const config = useAuthConfiguration();
  const [phase, setPhase] = useState<Phase>("off");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // `busy` is set synchronously on an Autofill click and cleared when that request finishes, so a second quick click
  // (before the disabled button re-renders) opens no second tab. `sent` orders every connect, background ones included;
  // a background refresh from "Apply on official site" never touches `busy` or the panel.
  const busy = useRef(false);
  const sent = useRef(0);

  useEffect(() => {
    if (!config || !extensionCanFill(officialUrl) || !extensionSupportedHere(window.location.origin)) return;
    let active = true;
    void extensionStatus().then(({ installed }) => { if (active) setPhase(installed ? "installed" : "missing"); });
    return () => { active = false; };
  }, [config, officialUrl]);

  /** Reads the session and hands the extension the current access token (only that). */
  async function send() {
    if (!config) return { ok: false as const, error: "expired" };
    let accessToken: string | undefined;
    try {
      const { data } = await createBrowserSupabaseClient(config).auth.getSession();
      accessToken = data.session?.access_token;
    } catch { /* treated as an expired session below */ }
    if (!accessToken) return { ok: false as const, error: "expired" };
    const order = ++sent.current;
    const result = await extensionConnect(accessToken);
    // "cancelled": a newer connect reached the extension first and saves the details instead, so not a failure.
    return !result.ok && result.error === "cancelled" && sent.current !== order ? { ok: true as const } : result;
  }

  /** The Autofill button: its outcome shows under the button. Only one runs at a time (see `busy`). */
  async function connectForeground() {
    setPending(true);
    setError(null);
    let result: Awaited<ReturnType<typeof send>> = { ok: false, error: "unknown" };
    try { result = await send(); }
    finally {
      busy.current = false;
      setPending(false);
      setError(result.ok ? null : connectErrorMessage(result.error));
    }
  }

  /**
   * "Apply on official site": a quiet refresh that never touches the panel's state. It asks the extension first and
   * sends the token only while it reports `connected: true`, so a student who pressed Disconnect in the extension popup
   * stays disconnected; only an explicit Autofill click connects again. Not installed or no answer: nothing is sent.
   */
  function connectBackground() {
    void extensionStatus()
      .then(({ connected }) => connected === true ? send() : undefined)
      .catch(() => undefined);
  }

  function autofill() {
    if (busy.current) return;
    busy.current = true;
    // Opened inside the click handler, before any await, so the browser does not block it as a pop-up.
    window.open(officialUrl, "_blank", "noopener,noreferrer");
    void connectForeground();
  }

  return <>
    {/* "Apply on official site" refreshes the extension's details too, without delaying the link. */}
    <span className="contents" onClickCapture={phase === "installed" ? connectBackground : undefined}>{children}</span>
    {phase === "installed" && <>
      <Button variant="secondary" className="gap-2 rounded-full text-sm font-semibold" disabled={pending} onClick={autofill}>
        Autofill with the InternCalling extension<span className="sr-only"> (opens the application in a new tab)</span>
      </Button>
      <p role="status" className={error ? "basis-full text-sm text-danger-foreground" : "metadata-text basis-full"}>
        {pending ? "Sending your details to the extension…" : error ?? HINT}
      </p>
    </>}
    {phase === "missing" && <p className="metadata-text">
      Install the extension to fill this form automatically.{" "}
      <Link href="/extension" className="font-medium text-accent underline underline-offset-2 hover:text-accent-hover">How to install</Link>
    </p>}
  </>;
}
