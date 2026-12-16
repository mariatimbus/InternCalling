"use client";

import { useEffect, useRef, useState } from "react";
import {
  deleteGeneratedDocument, generatedDocumentError, generatedDocumentHref, generatedKindLabel, listGeneratedDocuments,
  type GeneratedDocument,
} from "@/lib/generated-documents";
import { resumeDate } from "@/lib/resume-pdf";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

type Status = "loading" | "ready" | "unavailable";
const withoutKey = (record: Record<string, string>, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
const kindWord = (item: GeneratedDocument) => item.kind === "resume" ? "CV" : "cover letter";

/** Resumes -> "Tailored for jobs": every CV and cover letter generated for a job, to download again or delete. */
export function TailoredDocuments({ transport }: { transport?: typeof fetch }) {
  const [status, setStatus] = useState<Status>("loading");
  const [items, setItems] = useState<GeneratedDocument[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const operation = new AbortController();
    listGeneratedDocuments(transport, operation.signal).then(
      value => { if (!operation.signal.aborted) { setItems(value); setStatus("ready"); } },
      () => { if (!operation.signal.aborted) setStatus("unavailable"); });
    return () => operation.abort();
  }, [transport, attempt]);
  useEffect(() => { if (confirming) confirmation.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, [confirming]);

  async function remove(item: GeneratedDocument) {
    setDeleting(item.id); setNotice("");
    setErrors(current => withoutKey(current, item.id));
    try {
      await deleteGeneratedDocument(item.id, transport);
      setItems(current => current.filter(entry => entry.id !== item.id));
      setConfirming(null);
      setNotice(`Deleted the ${kindWord(item)} for ${item.title}.`);
      heading.current?.focus();
    } catch (error) {
      setErrors(current => ({ ...current, [item.id]: generatedDocumentError(error instanceof Error ? error.message : "") }));
    } finally { setDeleting(null); }
  }

  return <section id="tailored" aria-labelledby="tailored-title" aria-busy={status === "loading" || deleting !== null} className="mt-10 scroll-mt-24">
    <h2 id="tailored-title" ref={heading} tabIndex={-1} className="section-title">Tailored for jobs</h2>
    <p className="reading-text mt-2">CVs and cover letters you generated for a job, ready to download again.</p>
    {status === "loading" ? <p role="status" className="mt-5 text-sm text-muted">Loading your tailored documents…</p>
      : status === "unavailable" ? <div className="mt-5 space-y-3">
        <p role="alert" className="rounded-control border border-danger-border bg-danger-surface p-4 text-sm text-danger-foreground">Your tailored documents could not be loaded.</p>
        <Button variant="secondary" onClick={() => { setStatus("loading"); setAttempt(value => value + 1); }}>Try again</Button>
      </div>
        : items.length === 0 ? <div className="mt-5 rounded-card border border-dashed border-border px-5 py-10 text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-card bg-elevated text-accent"><Icon name="resume" /></span>
          <p className="reading-text">Generate a tailored CV from any job to keep it here.</p>
        </div>
          : <ul aria-label="Tailored documents" className="mt-5 grid gap-3 md:grid-cols-2">
            {items.map(item => {
              const kind = generatedKindLabel[item.kind];
              const name = `${kind} for ${item.title}`;
              return <li key={item.id} className="min-w-0 rounded-card border border-line bg-surface p-5">
                <article aria-label={name} className="flex h-full flex-col gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-primary/10 text-accent"><Icon name={item.kind === "resume" ? "resume" : "applications"} /></span>
                    <div className="min-w-0 flex-1">
                      <Badge variant={item.kind === "resume" ? "accent" : "neutral"}>{kind}</Badge>
                      <h3 className="card-title mt-2 break-words">{item.title}</h3>
                      {item.organization && <p className="mt-1 break-words text-sm text-muted">{item.organization}</p>}
                      <p className="metadata-text mt-1">Generated <time dateTime={item.created_at}>{resumeDate(item.created_at)}</time></p>
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <a href={generatedDocumentHref(item.id)} download={item.filename} aria-label={`Download ${name}`}
                      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-control border border-border/60 bg-surface px-3 py-2 text-sm font-medium text-foreground hover:border-accent/70 hover:bg-elevated">
                      Download</a>
                    <Button id={`delete-${item.id}`} variant="ghost" size="sm" aria-label={`Delete ${name}`} disabled={deleting !== null}
                      aria-expanded={confirming === item.id} onClick={() => { setNotice(""); setConfirming(item.id); }}>Delete</Button>
                  </div>
                  {confirming === item.id && <div ref={confirmation} role="group" aria-label={`Confirm deleting ${name}`} className="rounded-control border border-border bg-background p-4">
                    <p className="card-title">Delete this {kindWord(item)}?</p>
                    <p className="reading-text mt-1">The saved PDF is removed. You can generate a new one from the job.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="secondary" size="sm" disabled={deleting === item.id} onClick={() => { setConfirming(null); document.getElementById(`delete-${item.id}`)?.focus(); }}>Keep</Button>
                      <Button size="sm" disabled={deleting === item.id} onClick={() => { void remove(item); }}>{deleting === item.id ? "Deleting…" : "Confirm delete"}</Button>
                    </div>
                  </div>}
                  {errors[item.id] && <p role="alert" className="rounded-control border border-danger-border bg-danger-surface p-3 text-sm text-danger-foreground">{errors[item.id]}</p>}
                </article>
              </li>;
            })}
          </ul>}
    <p role="status" className="mt-4 text-sm empty:hidden">{notice}</p>
  </section>;
}
