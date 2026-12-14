/*
 * Which profile value belongs in which form field. Pure functions, no DOM, so the
 * rules run the same in the browser and in the Node tests.
 *
 * A field is described by what the page tells about it: tag, type, id, name,
 * autocomplete, role, its label text and, for a select, its options. The rules were
 * written from real application forms on Greenhouse, Lever and Ashby (9 Dec 2026).
 *
 * Safety rules, in this order:
 * 1. Never touch files, checkboxes, radios, comboboxes, textareas or hidden fields:
 *    CV uploads, consent boxes, yes/no questions and free-text answers are the
 *    student's own.
 * 2. Never fill a field whose label asks about salary, gender, ethnicity, disability,
 *    citizenship, visa, age or consent, even if another rule would match.
 * 3. Never overwrite a field that already has a value.
 * 4. Never submit. Filling is all this code does.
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

  // Label wording, for custom questions. Only labels up to 120 characters: a longer
  // label is a question to answer in the student's own words. Lever's real
  // graduation question is 84 ("... month and year (e.g. December 2026).").
  const BY_LABEL = [
    [/\bfirst name\b|given name|vorname|prénom/, "firstName"],
    [/\blast name\b|surname|family name|nachname/, "lastName"],
    [/^(full )?name$|first (&|and) last name|^your name$/, "fullName"],
    [/e-?mail/, "email"],
    [/phone|mobile|telefon/, "phone"],
    [/linkedin/, "linkedin"],
    [/github/, "github"],
    [/portfolio|personal website|^website|homepage/, "website"],
    [/universit|school|college|hochschule/, "university"],
    [/\bmajor\b|field of study|studiengang|course of study|what are you studying/, "degree"],
    [/graduat/, "graduation"],
    [/current location|^location$|^city$|where are you (based|located)|work location/, "location"],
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

  /** The profile key a field asks for, or null when it must be left alone. */
  function fieldFor(field) {
    const tag = (field.tag || "input").toLowerCase();
    const type = (field.type || "").toLowerCase();
    if (tag === "textarea" || field.role === "combobox") return null;
    if (tag === "input" && !FILLABLE_TYPES.has(type)) return null;
    if (tag !== "input" && tag !== "select") return null;
    const label = cleanLabel(field.label);
    if (SENSITIVE.test(label)) return null;
    for (const [test, key] of BY_ATTRIBUTE) {
      if (test(field)) return key;
    }
    if (!label || label.length > MAX_LABEL) return null;
    for (const [pattern, key] of BY_LABEL) {
      if (pattern.test(label)) return key;
    }
    return null;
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

  const api = { PROFILE_KEYS, cleanLabel, fieldFor, valueFor, plan };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InternCallingFields = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
