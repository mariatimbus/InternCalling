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
  const latest = useRef(0);

  useEffect(() => {
    if (!config || !extensionCanFill(officialUrl) || !extensionSupportedHere(window.location.origin)) return;
    let active = true;
    void extensionStatus().then(({ installed }) => { if (active) setPhase(installed ? "installed" : "missing"); });
    return () => { active = false; };
  }, [config, officialUrl]);

  /** Hands the extension the current access token (only that). `report` shows the outcome under the button. */
  async function connect(report: boolean) {
    if (!config) return;
    const request = ++latest.current;
    if (report) { setPending(true); setError(null); }
    let accessToken: string | undefined;
    try {
      const { data } = await createBrowserSupabaseClient(config).auth.getSession();
      accessToken = data.session?.access_token;
    } catch { /* treated as an expired session below */ }
    const result = accessToken ? await extensionConnect(accessToken) : { ok: false as const, error: "expired" };
    if (!report || request !== latest.current) return;
    setPending(false);
    setError(result.ok ? null : connectErrorMessage(result.error));
  }

  function autofill() {
    // Opened inside the click handler, before any await, so the browser does not block it as a pop-up.
    window.open(officialUrl, "_blank", "noopener,noreferrer");
    void connect(true);
  }

  return <>
    {/* "Apply on official site" refreshes the extension's details too, without delaying the link. */}
    <span className="contents" onClickCapture={phase === "installed" ? () => { void connect(false); } : undefined}>{children}</span>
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
