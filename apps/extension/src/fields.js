/*
 * Which profile value belongs in which form field. Pure functions, no DOM, so the
 * rules run the same in the browser and in the Node tests.
 *
 * A field is described by what the page tells about it: tag, type, id, name,
 * autocomplete, role, its label text and, for a select, its options. The rules were
 * written from real application forms on Greenhouse, Lever and Ashby (9 Dec 2026).
 *
 * Safety rules, in this order:
 * 1. Never touch checkboxes, radios, comboboxes, textareas or hidden fields: consent
 *    boxes, yes/no questions and free-text answers are the student's own. The only
 *    file field touched is the CV/resume one (resumeIndex), with the student's own
 *    CV from InternCalling; never a cover letter, transcript or any other file. The
 *    only combobox touched is Greenhouse's School search (schoolSearchIndex), and
 *    only with an option named exactly as the student's university.
 * 2. Never fill a field whose label asks about salary, gender, ethnicity, disability,
 *    citizenship, visa, age or consent, even if another rule would match.
 * 3. A label must ask for the value itself ("Phone number", "What is your major?"),
 *    not merely mention it: "Describe your university project", "Previous phone" or
 *    "University email" stay empty, even when the ATS marks the field as email/tel.
 * 4. Never overwrite a field that already has a value.
 * 5. Never submit. Filling is all this code does.
 */
(function (root) {
  "use strict";

  const PROFILE_KEYS = [
    "firstName",
    "lastName",
    "email",
    "phone",
    "location",
    "linkedin",
    "github",
    "website",
    "university",
    "degree",
    "graduation",
  ];

  const FILLABLE_TYPES = new Set(["text", "email", "tel", "url", "search", ""]);

  // Questions a tool must never answer for a student.
  const SENSITIVE =
    /salary|compensation|gehalt|gender|\bsex\b|pronoun|\brace\b|ethnic|disab|veteran|citizenship|nationality|visa|sponsor|legally|work permit|birth|\bage\b|religio|criminal|password|consent|agree|declare|privacy|how did you (hear|learn)|why/i;

  // Questions to answer in the student's own words, however short.
  const OPEN_ENDED =
    /\b(describe|explain|tell us|share|example|project|experience|proud|favou?rite|why|which (one|project|repo)|how (do|did|would|will|have|can|much|many)|what (did|do|would|will|have) you)\b/i;

  // An email or phone that belongs to someone or something else than the student's
  // own contact details: a previous number, a school address, an emergency contact.
  const QUALIFIED =
    /\b(previous|former|prior|old|other|alternat\w*|secondary|second|additional|backup|emergency|reference|referee|referr\w*|manager|supervisor|parent|guardian|recruiter|university|school|student|college|academic|work|business|company|office|home)\b/i;
  const CONTACT_KEYS = new Set(["email", "phone"]);

  // Strong signals: attributes the ATS sets itself, checked before any label.
  const BY_ATTRIBUTE = [
    [(f) => f.autocomplete === "given-name" || f.id === "first_name", "firstName"],
    [(f) => f.autocomplete === "family-name" || f.id === "last_name", "lastName"],
    [(f) => f.autocomplete === "email" || f.type === "email" || f.id === "email", "email"],
    [(f) => f.id === "_systemfield_email" || f.name === "email", "email"],
    [(f) => f.autocomplete === "tel" || f.type === "tel" || f.name === "phone", "phone"],
    [(f) => f.id === "_systemfield_phone" || f.id === "phone", "phone"],
    [(f) => f.name === "urls[LinkedIn]", "linkedin"],
    [(f) => f.name === "urls[GitHub]", "github"],
    [(f) => f.name === "urls[Portfolio]", "website"],
    [(f) => f.name === "location" || f.id === "location-input", "location"],
    [(f) => f.autocomplete === "name" || f.name === "name", "fullName"],
    [(f) => f.id === "_systemfield_name", "fullName"],
  ];

  // Label wording, for custom questions. Each pattern must match the whole label
  // once the polite wrapping is removed (see coreLabel), so a label that only
  // mentions a word ("Describe your university project") matches nothing. Only
  // labels up to 120 characters; Lever's real graduation question is 84
  // ("When are you graduating? Please list the full month and year (e.g. December 2026).").
  const BY_LABEL = [
    [/^(first|given) name$|^vorname$|^prénom$/, "firstName"],
    [/^(last|family) name$|^surname$|^nachname$|^nom de famille$/, "lastName"],
    [/^(full |legal )?name$|^first (&|and) last name$|^name and surname$/, "fullName"],
    [/^e-?mail( address)?$/, "email"],
    [/^(phone|telephone|mobile|cell|mobile phone|cell phone)( number| no)?$|^telefon(nummer)?$|^handynummer$/, "phone"],
    [/^linkedin( profile)?( url| link)?$/, "linkedin"],
    [/^github( profile)?( url| link)?$/, "github"],
    [/^(portfolio|personal website|website|homepage|personal homepage|portfolio website)( url| link)?$/, "website"],
    [
      /^(university|school|college|hochschule|universität)( name)?$|^name of (the )?(university|school)$|^(which|what) (university|school|college) (are you attending|do you attend|are you enrolled at|are you studying at)$/,
      "university",
    ],
    [/^(major|field of study|studiengang|course of study|study programme?|degree programme?)$|^what are you studying$/, "degree"],
    [
      /^(expected |anticipated )?graduation( date| year| month| month and year)?$|^when (are|will|do) you (expect to )?graduat(e|ing)\b/,
      "graduation",
    ],
    [/^(current )?(location|city)$|^city of residence$|^where are you (currently )?(based|located)$|^work location$/, "location"],
  ];
  const MAX_LABEL = 120;

  function cleanLabel(text) {
    return String(text || "")
      .replace(/[*✱]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[?:.]+$/, "")
      .trim()
      .toLowerCase();
  }

  /** The label without its polite wrapping: "What is your major (optional)" -> "major". */
  function coreLabel(label) {
    return label
      .replace(/\((optional|required)\)/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^(please )?(enter|provide|add|list|share) /, "")
      .replace(/^(what is|what's) /, "")
      .replace(/^your /, "")
      .trim();
  }

  /** The profile key a field asks for, or null when it must be left alone. */
  function fieldFor(field) {
    const tag = (field.tag || "input").toLowerCase();
    const type = (field.type || "").toLowerCase();
    if (tag === "textarea" || field.role === "combobox") return null;
    if (tag === "input" && !FILLABLE_TYPES.has(type)) return null;
    if (tag !== "input" && tag !== "select") return null;
    const label = cleanLabel(field.label);
    if (SENSITIVE.test(label) || OPEN_ENDED.test(label)) return null;
    const allowed = (key) => !(CONTACT_KEYS.has(key) && QUALIFIED.test(label));
    for (const [test, key] of BY_ATTRIBUTE) {
      if (test(field)) return allowed(key) ? key : null;
    }
    if (!label || label.length > MAX_LABEL) return null;
    const core = coreLabel(label);
    for (const [pattern, key] of BY_LABEL) {
      if (pattern.test(core)) return allowed(key) ? key : null;
    }
    return null;
  }

  // The CV field: the ATS's own resume input, or a file field labelled as the CV.
  const RESUME_ATTRIBUTE = (f) =>
    f.id === "resume" || f.name === "resume" || f.id === "resume-upload-input" ||
    f.id === "_systemfield_resume" || f.name === "_systemfield_resume";
  const RESUME_LABEL = /^(resume|résumé|cv|resume\/cv|cv\/resume|curriculum vitae|lebenslauf)( \(pdf\))?$/;
  const NOT_RESUME =
    /cover|letter|anschreiben|motivation|transcript|zeugnis|certificat|portfolio|sample|photo|picture|image|other|additional/i;

  /**
   * The index of the empty CV/resume file field, or -1. Only one field, the first
   * that is clearly the CV; a field that already holds a file is left alone.
   */
  function resumeIndex(fields) {
    return fields.findIndex((field) => {
      if ((field.tag || "input").toLowerCase() !== "input") return false;
      if ((field.type || "").toLowerCase() !== "file") return false;
      if (field.files > 0) return false;
      const label = cleanLabel(field.label);
      if (NOT_RESUME.test(`${field.id || ""} ${field.name || ""} ${label}`)) return false;
      return RESUME_ATTRIBUTE(field) || RESUME_LABEL.test(coreLabel(label));
    });
  }

  /**
   * The index of Greenhouse's own School search (education section), or -1. It is the
   * one searchable list (combobox) touched: content.js searches it for the student's
   * university and picks an option only when its text is exactly that name. Only the
   * first school, and only while nothing is chosen in it.
   */
  function schoolSearchIndex(fields) {
    return fields.findIndex(
      (field) =>
        (field.tag || "input").toLowerCase() === "input" &&
        field.role === "combobox" &&
        field.id === "school--0" &&
        cleanLabel(field.label) === "school" &&
        !String(field.selected || "").trim()
    );
  }

  /** The index of the option whose text is exactly `wanted` (case and spaces aside), or -1. */
  function exactOption(texts, wanted) {
    const norm = (text) => String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
    const target = norm(wanted);
    return target ? texts.findIndex((text) => norm(text) === target) : -1;
  }

  /** The value for a key; "fullName" is built from first and last name. */
  function valueFor(key, profile) {
    if (key === "fullName") {
      return [profile.firstName, profile.lastName]
        .map((part) => String(part || "").trim())
        .filter(Boolean)
        .join(" ");
    }
    return String(profile[key] || "").trim();
  }

  /**
   * What to fill: [{ index, key, value }] for the fields (in page order) that ask
   * for a profile value, are still empty and have a value to put in. A select is
   * filled only with an option whose text equals the profile value.
   */
  function plan(fields, profile) {
    const steps = [];
    fields.forEach((field, index) => {
      if (String(field.value || "").trim()) return;
      const key = fieldFor(field);
      if (!key) return;
      let value = valueFor(key, profile || {});
      if (!value) return;
      if ((field.tag || "").toLowerCase() === "select") {
        const wanted = value.toLowerCase();
        const option = (field.options || []).find(
          (o) => String(o.text || "").trim().toLowerCase() === wanted
        );
        if (!option) return;
        value = option.value;
      }
      steps.push({ index, key, value });
    });
    return steps;
  }

  const api = {
    PROFILE_KEYS,
    cleanLabel,
    coreLabel,
    fieldFor,
    valueFor,
    plan,
    resumeIndex,
    schoolSearchIndex,
    exactOption,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InternCallingFields = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
