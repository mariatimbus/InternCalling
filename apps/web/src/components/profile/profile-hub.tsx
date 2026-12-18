"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { createProfileServices } from "@/lib/profile-services";
import type { Profile, Skill } from "@/lib/api/types";
import { completionItems, isProfileFieldComplete } from "@/lib/profile-completion";
import { refreshCompletion } from "@/app/(workspace)/profile/completion-actions";
import { Button } from "@/components/ui/button";
import { ProfileCompletion } from "./profile-completion";
import { ProfileContactLinks } from "./profile-contact-links";
import type { LegacyLinks } from "@/lib/profile-contact";
import { ProfileEditor, type ProfileEditorHandle } from "./profile-editor";
import { ProfileSkills } from "./profile-skills";
import { PublicationsSection } from "./publications-section";
import { LanguagesSection } from "./languages-section";
import { HonoursSection } from "./honours-section";
import { CertificatesSection } from "./certificates-section";
import { ProjectsSection } from "./projects-section";
import { ExperienceSection } from "./experience-section";
import { ProfileSectionTabs, ProfileStickyAside } from "./profile-section-nav";
import { PROFILE_GROUPS, type ProfileGroupId } from "@/lib/profile-scroll";

export function ProfileHub({ initialProfile, initialSkills, insightsEnabled = false, contactEmail, legacyLinks }: {
  initialProfile: Profile; initialSkills: Skill[] | null; insightsEnabled?: boolean; contactEmail?: string; legacyLinks?: LegacyLinks;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [skills, setSkills] = useState(initialSkills);
  const [profileKnown, setProfileKnown] = useState(true);
  const [skillsKnown, setSkillsKnown] = useState(initialSkills !== null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const revision = useRef(0);
  const editor = useRef<ProfileEditorHandle>(null);
  const skillsSection = useRef<HTMLDivElement>(null);
  const retry = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true; setPending(true);
    const startedAt = revision.current;
    try {
      const result = await refreshCompletion();
      if (startedAt !== revision.current) return;
      if (result.profile) setProfile(result.profile);
      if (result.skills) setSkills(result.skills);
      setProfileKnown(!!result.profile); setSkillsKnown(!!result.skills);
    } catch { if (startedAt === revision.current) { setProfileKnown(false); setSkillsKnown(false); } }
    finally { inFlight.current = false; setPending(false); }
  }, []);
  const changed = useCallback(() => { void retry(); }, [retry]);
  // Factory stores this event callback; it never reads React refs during render.
  // eslint-disable-next-line react-hooks/refs
  const services = useMemo(() => createProfileServices({ changed }), [changed]);
  const fields = insightsEnabled && profileKnown ? completionItems.filter(
    (item) => item.key !== "skills" && !isProfileFieldComplete(profile, item.key),
  ) : [];
  const addSkills = insightsEnabled && skillsKnown && skills?.length === 0;
  // One entry per section after the editor's own, keyed by the ids in PROFILE_SECTIONS (which also builds the tabs).
  const groups: Record<ProfileGroupId, ReactNode> = {
    "profile-experience": <ExperienceSection service={services.experience} />,
    "profile-skills": <ProfileSkills initialSkills={initialSkills} persistedSkills={skills} onConfirmed={(saved) => { revision.current++; setSkills(saved); setSkillsKnown(true); }} onUnavailable={() => { revision.current++; setSkillsKnown(false); }} />,
    "profile-projects": <ProjectsSection service={services.projects} />,
    "profile-certificates": <CertificatesSection service={services.certificates} />,
    "profile-honours": <HonoursSection service={services.honours} />,
    "profile-languages": <LanguagesSection service={services.languages} />,
    "profile-publications": <PublicationsSection service={services.publications} />,
  };
  return <>
    <ProfileSectionTabs />
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_19rem] xl:gap-12">
    <div data-profile-document className="min-w-0">
      <ProfileEditor ref={editor} initialProfile={initialProfile} persistedProfile={profile} contactEmail={contactEmail} legacyLinks={legacyLinks} onConfirmed={(saved) => { revision.current++; setProfile(saved); setProfileKnown(true); }} onUnavailable={() => { revision.current++; setProfileKnown(false); }} />
      {PROFILE_GROUPS.map((id) => <div key={id} id={id} data-profile-group ref={id === "profile-skills" ? skillsSection : undefined}>{groups[id]}</div>)}
    </div>
    <ProfileStickyAside aria-label="Profile completion" data-profile-sidebar className="min-w-0 space-y-5">
      <ProfileCompletion profile={profileKnown ? profile : null} skills={skillsKnown ? skills : null} pending={pending} onRetry={() => { void retry(); }} />
      <ProfileContactLinks profile={profile} legacyLinks={legacyLinks} onEdit={() => editor.current?.edit("phone")} />
      {insightsEnabled && (fields.length > 0 || addSkills) && <section className="rounded-xl border border-line p-5" aria-labelledby="profile-insights-title">
        <h2 id="profile-insights-title" className="section-title">Profile Insights</h2>
        <ul className="mt-4 space-y-2">
          {fields.map(({ key, label }) => key !== "skills" && <li key={key}>
            <Button variant="secondary" size="sm" onClick={() => editor.current?.edit(key)}>{"Add " + label.toLowerCase()}</Button>
          </li>)}
          {addSkills && <li><Button variant="secondary" size="sm"
            onClick={() => skillsSection.current?.querySelector<HTMLButtonElement>("[data-add-skills]")?.click()}>Add skills</Button></li>}
        </ul>
      </section>}
    </ProfileStickyAside>
    </div>
  </>;
}
