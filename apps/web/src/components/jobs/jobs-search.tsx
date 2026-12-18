"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Flag } from "@/components/ui/flag";
import { Icon } from "@/components/ui/icon";
import { Select } from "@/components/ui/select";
import { SEARCH_BAR_HEIGHT, SearchBar } from "@/components/ui/search-bar";
import type { CountryOption } from "@/lib/explore-filters";

/**
 * `location`: the free-text place of an older link or saved search (`?location=Berlin`), read by lib/jobs-url. There is
 * no input for it any more (Country is the only way to pick a new place), but it is kept on every navigation, shown as a
 * chip and counted, so a restored search never silently widens to every location. Only its chip or "Clear filters" drop it.
 */
type Filters = { country: string; location: string; degree_level: string; study_year: string; work_model: string; schedule: string; field: string; posted_within: string; no_experience: string; include_ineligible: string };

const suggestions = [
  { label: "Software Engineering", query: "software", aliases: ["swe", "software developer", "frontend", "backend"] },
  { label: "AI / ML", query: "machine learning", aliases: ["ai", "ml", "artificial intelligence"] },
  { label: "Data", query: "data", aliases: ["data science", "analytics", "data engineering"] },
  { label: "Cybersecurity", query: "cybersecurity", aliases: ["cyber", "security", "infosec"] },
  { label: "Quant", query: "quant", aliases: ["quantitative", "quant finance"] },
  { label: "Robotics", query: "robotics", aliases: ["robot", "automation"] },
  { label: "Embedded Systems Engineering", query: "embedded", aliases: ["firmware", "microcontroller", "embedded software"] },
];

const studyOptions = [
  ["bachelor:1", "Undergraduate first year"],
  ["bachelor:2", "Undergraduate second year"],
  ["bachelor:3", "Undergraduate third year"],
  ["bachelor:4", "Undergraduate fourth year"],
  ["master:1", "Master’s first year"],
  ["master:2", "Master’s second year"],
] as const;
const degreeOptions = [
  ["bachelor:", "Any undergraduate year"],
  ["master:", "Any master’s year"],
  ["both:", "Both degree levels"],
] as const;
const degreeLabels: Record<string, string> = { bachelor: "Undergraduate", master: "Master’s", both: "Both degree levels" };
const emptyFilters: Filters = { country: "", location: "", degree_level: "", study_year: "", work_model: "", schedule: "", field: "", posted_within: "", no_experience: "", include_ineligible: "" };
// One choice per group; "" means any. Values match the API (see lib/jobs-url).
const choiceGroups = [
  { name: "schedule", label: "Schedule", options: [["full_time", "Full-time"], ["part_time", "Part-time / working student"]] },
  { name: "work_model", label: "Work model", options: [["remote", "Remote"], ["hybrid", "Hybrid"], ["onsite", "On-site"]] },
  { name: "posted_within", label: "Date posted", options: [["1", "Past 24 hours"], ["3", "Past 3 days"], ["7", "Past week"], ["30", "Past month"]] },
] as const;
const fieldOptions = [["software", "Software engineering"], ["data", "Data, AI & ML"], ["hardware", "Hardware & embedded"], ["security", "Security"], ["product", "Product & design"], ["mechanical", "Mechanical & aerospace"], ["business", "Business"]] as const;
const optionLabel = (name: string, value: string) => (name === "field" ? fieldOptions : choiceGroups.find((group) => group.name === name)?.options ?? [])
  .find(([option]) => option === value)?.[1] ?? value;

/**
 * `countries`: every country with postings, by English name, with its number of postings (/opportunities/counts),
 * built on the server. The Country filter sends `country=<ISO code>`, the API's exact derived country.
 */
export function JobsSearch({ search, applied, sort = "", navigationKey, basePath = "/jobs", countries = [] }: { search: string; applied: Filters; sort?: string; navigationKey: string; basePath?: string; countries?: readonly CountryOption[] }) {
  const router = useRouter();
  const listId = useId();
  const drawerId = useId();
  const formId = useId();
  const searchId = useId();
  const eligibilityHintId = useId();
  const [keyword, setKeyword] = useState(search);
  const [previousNavigation, setPreviousNavigation] = useState(navigationKey);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState(applied);
  if (navigationKey !== previousNavigation) {
    setPreviousNavigation(navigationKey);
    setKeyword(search);
    setShowSuggestions(false);
    setActiveIndex(-1);
    setFiltersOpen(false);
  }

  const term = keyword.trim().toLowerCase();
  const matches = term ? suggestions.map((suggestion) => {
    const names = [suggestion.label.toLowerCase(), suggestion.query, ...suggestion.aliases];
    const rank = names.some((name) => name.startsWith(term)) ? 0 : names.some((name) => name.includes(term)) ? 1 : 2;
    return { ...suggestion, rank };
  }).filter(({ rank }) => rank < 2).sort((a, b) => a.rank - b.rank).slice(0, 5) : [];
  const visible = showSuggestions && matches.length > 0;
  const appliedStudy = applied.degree_level + ":" + applied.study_year;
  const draftStudy = draft.degree_level + ":" + draft.study_year;
  const studyLabel = [...studyOptions, ...degreeOptions].find(([value]) => value === appliedStudy)?.[1]
    ?? [degreeLabels[applied.degree_level], applied.study_year && "Year " + applied.study_year].filter(Boolean).join(" · ");
  const extraChips = (["work_model", "schedule", "field", "posted_within"] as const).filter((name) => applied[name])
    .map((name) => ({ name, label: optionLabel(name, applied[name]) }));
  if (applied.no_experience) extraChips.push({ name: "no_experience" as never, label: "No experience required" });
  if (applied.include_ineligible) extraChips.push({ name: "include_ineligible" as never, label: "Including roles you're not eligible for" });
  const appliedCountry = countries.find(({ code }) => code === applied.country)?.name ?? applied.country;
  const appliedLocation = applied.location?.trim() ?? "";
  const filterCount = Number(Boolean(applied.country)) + Number(Boolean(appliedLocation)) + Number(Boolean(studyLabel)) + extraChips.length;

  function navigate(query: string, filters: Filters) {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    for (const [name, value] of Object.entries(filters)) {
      if (value.trim()) params.set(name, value.trim());
    }
    // Sorting is not a filter: searching, applying or clearing filters keeps the chosen order.
    if (sort) params.set("sort", sort);
    router.push(basePath + (params.size ? "?" + params : ""));
  }

  function searchFor(query: string) {
    setShowSuggestions(false);
    setActiveIndex(-1);
    setKeyword(query);
    navigate(query, applied);
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && visible) {
      event.preventDefault();
      setShowSuggestions(false);
      setActiveIndex(-1);
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && matches.length) {
      event.preventDefault();
      setShowSuggestions(true);
      setActiveIndex((index) => {
        if (!visible || index < 0) return event.key === "ArrowDown" ? 0 : matches.length - 1;
        return (index + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      });
    }
    if (event.key === "Enter" && visible && matches[activeIndex]) {
      event.preventDefault();
      searchFor(matches[activeIndex].query);
    }
  }

  return <div className="mb-7 space-y-3">
    {/* The shared search bar (no country on Jobs); Filters sits beside it from 640px with the same height, under it before. */}
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
      <SearchBar action={basePath} id={searchId} label="Search opportunities" className="sm:flex-1"
        formProps={{ onSubmit: (event) => { event.preventDefault(); searchFor(keyword); } }}
        inputProps={{ role: "combobox", autoComplete: "off", value: keyword,
          "aria-autocomplete": "list", "aria-expanded": visible, "aria-controls": visible ? listId : undefined,
          "aria-activedescendant": visible && activeIndex >= 0 ? listId + "-" + activeIndex : undefined,
          onFocus: () => setShowSuggestions(true),
          onBlur: () => { setShowSuggestions(false); setActiveIndex(-1); },
          onChange: (event) => { setKeyword(event.target.value); setShowSuggestions(true); setActiveIndex(-1); },
          onKeyDown: onSearchKeyDown }}>
        {visible && <ul id={listId} role="listbox" aria-label="Suggested searches"
          className="absolute top-full right-0 left-0 z-20 mt-2 rounded-control border border-border bg-surface p-1 text-sm">
          {matches.map(({ label, query }, index) => <li key={query} id={listId + "-" + index} role="option"
            aria-selected={activeIndex === index} onPointerDown={(event) => event.preventDefault()} onClick={() => searchFor(query)}
            className={`cursor-pointer rounded-control px-3 py-2 hover:bg-elevated ${activeIndex === index ? "bg-elevated" : ""}`}>{label}</li>)}
        </ul>}
      </SearchBar>
      <Button variant="secondary" aria-haspopup="dialog" aria-controls={drawerId} aria-expanded={filtersOpen} className={`shrink-0 rounded-full! px-5 ${SEARCH_BAR_HEIGHT}`}
        onClick={() => { setDraft(applied); setFiltersOpen(true); }}>
        <Icon name="sliders" className="size-4" /> Filters{filterCount > 0 && ` (${filterCount})`}
      </Button>
    </div>
    {filterCount > 0 && <div aria-label="Applied filters" className="flex flex-wrap items-center gap-2 text-sm">
      {applied.country && <Button variant="secondary" size="sm" className="max-w-full gap-2 text-left"
        aria-label={`Remove country filter: ${appliedCountry}`}
        onClick={() => navigate(search, { ...applied, country: "" })}>
        <Flag code={applied.country} /><span className="min-w-0 [overflow-wrap:anywhere]">{appliedCountry}</span><span aria-hidden="true">×</span>
      </Button>}
      {/* Text only (React escapes it); the URL reader already trimmed it and capped it at 255 characters. */}
      {appliedLocation && <Button variant="secondary" size="sm" className="max-w-full text-left"
        aria-label={`Remove location ${appliedLocation}`}
        onClick={() => navigate(search, { ...applied, location: "" })}>
        <span className="min-w-0 [overflow-wrap:anywhere]">Location: {appliedLocation}</span><span aria-hidden="true">×</span>
      </Button>}
      {studyLabel && <Button variant="secondary" size="sm" className="max-w-full text-left"
        aria-label={`Remove education filter: ${studyLabel}`}
        onClick={() => navigate(search, { ...applied, degree_level: "", study_year: "" })}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{studyLabel}</span><span aria-hidden="true">×</span>
      </Button>}
      {extraChips.map(({ name, label }) => <Button key={name} variant="secondary" size="sm" className="max-w-full text-left"
        aria-label={`Remove filter: ${label}`} onClick={() => navigate(search, { ...applied, [name]: "" })}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span><span aria-hidden="true">×</span>
      </Button>)}
      <Button variant="ghost" size="sm" onClick={() => navigate(search, emptyFilters)}>Clear filters</Button>
    </div>}
    <Drawer id={drawerId} open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" size="skills"
      footer={<div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={() => setDraft(emptyFilters)}>Clear filters</Button>
        <Button type="submit" form={formId}>Apply filters</Button>
      </div>}>
      <form id={formId} className="min-h-0 space-y-4 overflow-y-auto px-5 pb-5"
        onSubmit={(event) => { event.preventDefault(); setFiltersOpen(false); setKeyword(search); navigate(search, draft); }}>
        {/* English names with the number of postings; a plain select, so no images inside the options. */}
        <Select label="Country" value={draft.country} onChange={(event) => setDraft({ ...draft, country: event.target.value })}>
          <option value="">Any country</option>
          {countries.map(({ code, name, total }) => <option key={code} value={code}>{name} ({total})</option>)}
        </Select>
        <Select label="Study year" value={draftStudy} onChange={(event) => {
          const [degree_level, study_year] = event.target.value.split(":");
          setDraft({ ...draft, degree_level, study_year });
        }}>
          <option value=":">Any degree or year</option>
          {appliedStudy !== ":" && ![...studyOptions, ...degreeOptions].some(([value]) => value === appliedStudy)
            && <option value={appliedStudy}>{studyLabel} (current filter)</option>}
          <optgroup label="Study year">
            {studyOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </optgroup>
          <optgroup label="Degree level only">
            {degreeOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </optgroup>
        </Select>
        {choiceGroups.map(({ name, label, options }) => <fieldset key={name} className="space-y-2 border-t border-border pt-3">
          <legend className="text-sm font-medium">{label}</legend>
          <div className="flex flex-wrap gap-2">
            {([["", "Any"], ...options] as const).map(([value, text]) => <label key={value || "any"}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${draft[name] === value ? "border-accent bg-primary/15 text-foreground" : "border-border text-muted hover:text-foreground"}`}>
              <input type="radio" name={name} value={value} checked={draft[name] === value} className="sr-only"
                onChange={() => setDraft({ ...draft, [name]: value })} />{text}
            </label>)}
          </div>
        </fieldset>)}
        <div className="border-t border-border pt-3">
          <Select label="Industry" value={draft.field} onChange={(event) => setDraft({ ...draft, field: event.target.value })}>
            <option value="">Any industry</option>
            {fieldOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </div>
        <fieldset className="space-y-2 border-t border-border pt-3">
          <legend className="text-sm font-medium">Required experience</legend>
          <label className="inline-flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={draft.no_experience === "true"}
              onChange={(event) => setDraft({ ...draft, no_experience: event.target.checked ? "true" : "" })} />
            Only postings that don&apos;t ask for prior experience
          </label>
        </fieldset>
        <fieldset className="space-y-1 border-t border-border pt-3">
          <legend className="text-sm font-medium">Eligibility</legend>
          <label className="inline-flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" aria-describedby={eligibilityHintId} checked={draft.include_ineligible === "true"}
              onChange={(event) => setDraft({ ...draft, include_ineligible: event.target.checked ? "true" : "" })} />
            Include roles I&apos;m not eligible for
          </label>
          <p id={eligibilityHintId} className="text-xs text-muted">Shown last when sorted by best match.</p>
        </fieldset>
      </form>
    </Drawer>
  </div>;
}
