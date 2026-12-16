"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from "react";
import type { Profile } from "@/lib/api/types";
import { changedProfileFields, editableProfileFields, profileDraft, programPosition, studyYears, validateProfileDraft, type ProfileDraft, type ProfileField, type ProfileFieldErrors } from "@/lib/profile-edit";
import { changedContactFields, contactDraft, contactFields, contactHints, contactLabels, requiredContactFields, validateContact, type ContactDraft, type ContactErrors, type ContactField, type LegacyLinks } from "@/lib/profile-contact";

const ordinal = (n: number) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");
import { saveProfile } from "@/app/(workspace)/profile/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { GraduationYearSelect } from "@/components/ui/graduation-year-select";
import { Field, fieldControl } from "@/components/ui/field";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { RelocationToggle } from "@/components/profile/relocation-toggle";

const labels: Record<ProfileField, string> = { full_name: "Full name", headline: "Headline", bio: "Bio", degree_level: "Degree level", university: "University", field_of_study: "Field of study", graduation_year: "Graduation year", location: "Location", study_year: "Year of study" };

type EditorField = ProfileField | ContactField;
const pick = <K extends string>(draft: Record<string, string>, keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, draft[key]])) as Record<K, string>;

export type ProfileEditorHandle = { edit: (field: EditorField) => void };
export function ProfileEditor({ initialProfile, persistedProfile, onConfirmed, onUnavailable, ref, contactEmail, legacyLinks }: {
  initialProfile: Profile; persistedProfile?: Profile; onConfirmed?: (profile: Profile) => void; onUnavailable?: () => void;
  ref?: Ref<ProfileEditorHandle>; contactEmail?: string; legacyLinks?: LegacyLinks;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const current = persistedProfile ?? profile;
  // Profile fields plus phone and links; LinkedIn/GitHub fall back to the old metadata links only while the profile has none.
  const editorDraft = (saved: Profile): ProfileDraft & ContactDraft => ({ ...profileDraft(saved), ...contactDraft(saved, legacyLinks) });
  const [draft, setDraft] = useState(() => editorDraft(initialProfile));
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [fields, setFields] = useState<ProfileFieldErrors & ContactErrors>({});
  const inFlight = useRef(false);
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const focusField = useRef<EditorField>("full_name");
  useEffect(() => { if (editing) form.current?.querySelector<HTMLElement>('[name="' + focusField.current + '"]')?.focus(); }, [editing]);
  const beginEdit = useCallback((field: EditorField) => {
    focusField.current = field;
    if (editing) form.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus();
    else { setProfile(current); setDraft({ ...profileDraft(current), ...contactDraft(current, legacyLinks) }); setSuccess(""); setEditing(true); }
  }, [editing, current, legacyLinks]);
  useImperativeHandle(ref, () => ({ edit: beginEdit }), [beginEdit]);

  function update(key: EditorField, value: string) { setDraft((current) => ({ ...current, [key]: value })); setFields((current) => ({ ...current, [key]: undefined })); }
  function close() { setDraft(editorDraft(current)); setEditing(false); setError(""); setFields({}); sectionTitle.current?.focus(); }
  function focusInvalid(problems: ProfileFieldErrors & ContactErrors) { const key = Object.keys(problems)[0]; if (key) form.current?.querySelector<HTMLElement>(`[name="${key}"]`)?.focus(); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    // Phone, LinkedIn and GitHub are required in this form only; the API keeps them optional.
    const problems = { ...validateProfileDraft(pick(draft, editableProfileFields)), ...validateContact(pick(draft, contactFields)) };
    setFields(problems); setError(""); setSuccess("");
    if (Object.keys(problems).length) { setError("Review the highlighted fields and try again."); focusInvalid(problems); return; }
    inFlight.current = true; setSaving(true);
    try {
      const result = await saveProfile({ ...changedProfileFields(profile, draft), ...changedContactFields(profile, pick(draft, contactFields)) });
      if (result.profile) {
        onConfirmed?.(result.profile); setProfile(result.profile); setDraft(editorDraft(result.profile)); setEditing(false); setSuccess(result.success ?? "Profile saved."); sectionTitle.current?.focus();
      } else { onUnavailable?.(); setError(result.error ?? "We could not save your profile. Try Save again."); setFields(result.fields ?? {}); if (result.fields) focusInvalid(result.fields); }
    } catch { onUnavailable?.(); setError("We could not confirm your profile was saved. Check your connection and try Save again. Your edits are still here."); }
    finally { inFlight.current = false; setSaving(false); }
  }
  function display(key: ProfileField) {
    if (key === "degree_level") return current.degree_level === "bachelor" ? "Bachelor's" : current.degree_level === "master" ? "Master's" : "Not provided";
    const value = current[key];
    return typeof value === "string" ? value.trim() || "Not provided" : value ?? "Not provided";
  }
  const input = (key: Exclude<ProfileField, "bio" | "degree_level">) => key === "graduation_year"
    ? <GraduationYearSelect label={labels[key]} name={key} value={draft[key]} disabled={saving} error={fields[key]} onChange={(event) => update(key, event.target.value)} />
    : <Input label={labels[key]} name={key} value={draft[key]} type="text" maxLength={255} disabled={saving} error={fields[key]} onChange={(event) => update(key, event.target.value)}
      {...(key === "full_name" ? { autoComplete: "name", hint: "Shown on your profile and in the file names of your tailored CVs and cover letters." } : {})} />;

  return <>
    <section id="profile-overview" className="py-7" aria-labelledby="profile-details-title">
    <div className="flex flex-wrap items-center justify-between gap-4"><h2 ref={sectionTitle} id="profile-details-title" tabIndex={-1} className="section-title">Profile details</h2>{!editing && <Button variant="ghost" size="sm" onClick={() => beginEdit("full_name")}><Icon name="pencil" className="size-4" />Edit profile</Button>}</div>
    {success && <p role="status" className="mt-5 text-sm leading-6">{success}</p>}
    {editing ? <form ref={form} onSubmit={submit} noValidate aria-busy={saving} className="mt-6 space-y-6">
      <p className="text-sm leading-6 text-muted">Leave a field blank to clear it. Clearing study or location details may require onboarding again before opening Jobs.</p>
      {input("full_name")}
      {input("headline")}
      <Field id="profile-bio" label="Bio" hint="Headline and bio describe you; they do not affect current matching." error={fields.bio}>
        <textarea id="profile-bio" name="bio" rows={5} value={draft.bio} disabled={saving} aria-invalid={!!fields.bio} aria-describedby={fields.bio ? "profile-bio-hint profile-bio-error" : "profile-bio-hint"} className={`${fieldControl} resize-y py-3`} onChange={(event) => update("bio", event.target.value)} />
      </Field>
      <div className="grid gap-6 sm:grid-cols-2">
        <Select label="Degree level" name="degree_level" value={draft.degree_level} disabled={saving} error={fields.degree_level} onChange={(event) => update("degree_level", event.target.value)}><option value="">Not provided</option><option value="bachelor">Bachelor&apos;s</option><option value="master">Master&apos;s</option></Select>
        <Select label="Year of study" name="study_year" value={draft.study_year} disabled={saving} error={fields.study_year} onChange={(event) => update("study_year", event.target.value)}>
          <option value="">Not provided</option>{studyYears.map((year, index) => <option key={year} value={year}>{ordinal(index + 1)} year</option>)}</Select>
        {input("graduation_year")}{input("university")}{input("field_of_study")}
      </div>
      {input("location")}
      <fieldset className="space-y-4">
        <legend className="card-title">Contact &amp; links</legend>
        <p className="text-sm leading-6 text-muted">Used to fill in application forms. Phone, LinkedIn and GitHub are required (marked *).</p>
        <div className="grid gap-6 sm:grid-cols-2">{contactFields.map((key) => { const required = requiredContactFields.includes(key); return <Input key={key} label={contactLabels[key]} name={key} hint={contactHints[key]} value={draft[key]} maxLength={255} disabled={saving} error={fields[key]}
          required={required} requiredMark={required} type={key === "phone" ? "tel" : "text"} autoComplete={key === "phone" ? "tel" : key === "website_url" ? "url" : "off"} inputMode={key === "phone" ? "tel" : "url"} spellCheck={false}
          onChange={(event) => update(key, event.target.value)} />; })}</div>
      </fieldset>
      {error && <ErrorState variant="danger" title="Profile could not be saved" description={error} />}
      {saving && <p role="status" className="text-sm text-muted">Saving your profile…</p>}
      <div className="flex flex-wrap gap-3"><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button><Button variant="secondary" disabled={saving} onClick={close}>Cancel</Button></div>
    </form> : <div className="mt-5 space-y-4">
      {/* The name is the card title; the headline introduces the student under it. */}
      <div>
        <h3 className={`text-xl font-semibold [overflow-wrap:anywhere] ${current.full_name?.trim() ? "text-foreground" : "text-muted"}`}>{current.full_name?.trim() || "Add your full name"}</h3>
        <p className="mt-1 text-base text-foreground [overflow-wrap:anywhere]">{current.headline?.trim() || "Add a headline to introduce yourself."}</p>
      </div>
      {current.bio?.trim() && <p className="reading-text max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]">{current.bio}</p>}
      <div className="flex flex-wrap gap-2 text-sm text-muted">
        {current.location?.trim() && <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-elevated px-3 py-1.5 [overflow-wrap:anywhere]"><span className="font-medium">Location</span>{current.location}</span>}
        {contactEmail && <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-full bg-elevated px-3 py-1.5 [overflow-wrap:anywhere]"><span className="font-medium">Email</span><span>{contactEmail}</span></span>}
      </div>
      <RelocationToggle initial={current.open_to_relocation === true} />
    </div>}
    </section>
    <section id="profile-education" aria-labelledby="profile-education-title" className="border-t border-line py-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="profile-education-title" className="section-title">Education</h2>
        <Button variant="ghost" size="sm" disabled={saving} onClick={() => beginEdit("university")}><Icon name="pencil" className="size-4" />Edit education</Button>
      </div>
      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h3 className="card-title [overflow-wrap:anywhere]">{current.university?.trim() || "University not provided"}</h3>
          <p className="reading-text mt-1 [overflow-wrap:anywhere]">{[current.degree_level ? display("degree_level") : "", current.field_of_study?.trim()].filter(Boolean).join(" · ") || "Add your degree and field of study."}</p>
        </div>
        <p className="metadata-text">Graduation year <span className="ml-2 font-medium text-foreground">{display("graduation_year")}</span></p>
        {programPosition(current.study_year, current.graduation_year) && <p className="metadata-text">Year of study <span className="ml-2 font-medium text-foreground">{programPosition(current.study_year, current.graduation_year)}</span></p>}
      </div>
    </section>
  </>;
}
