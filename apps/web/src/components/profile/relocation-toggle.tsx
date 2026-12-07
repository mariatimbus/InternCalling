"use client";

import { useState, useTransition } from "react";
import { saveRelocation } from "@/app/(workspace)/profile/actions";

/** "Open to internships abroad": saved at once; matches then accept any location. */
export function RelocationToggle({ initial }: { initial: boolean }) {
  const [open, setOpen] = useState(initial);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function change(next: boolean) {
    setOpen(next); setError("");
    start(async () => {
      const result = await saveRelocation(next);
      if (result.error) { setOpen(!next); setError(result.error); }
    });
  }
  return <div>
    <label className="inline-flex min-h-11 items-center gap-2 text-sm text-foreground">
      <input type="checkbox" name="open_to_relocation" checked={open} disabled={pending} onChange={(event) => change(event.target.checked)} className="size-4 accent-primary" />
      Open to internships abroad
    </label>
    {error && <p role="alert" className="text-sm text-danger-foreground">{error}</p>}
  </div>;
}
