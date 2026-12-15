// Field rules on the real forms read on 9 Dec 2026 (Isar Aerospace on Greenhouse,
// Woven by Toyota on Lever, Harmattan AI and Keyrock on Ashby). Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  fieldFor,
  plan,
  cleanLabel,
  coreLabel,
  valueFor,
  resumeIndex,
  schoolSearchIndex,
  exactOption,
} = require("../src/fields.js");

const PROFILE = {
  firstName: "Ana",
  lastName: "Pop",
  email: "ana.pop@example.com",
  phone: "+40 700 000 000",
  location: "Bucharest, Romania",
  linkedin: "https://linkedin.com/in/ana-pop-example",
  github: "https://github.com/ana-pop-example",
  website: "",
  university: "University of Bucharest",
  degree: "Computer Science",
  graduation: "June 2027",
};

const input = (fields) => ({ tag: "INPUT", type: "text", ...fields });

const GREENHOUSE = [
  input({ id: "first_name", autocomplete: "given-name", label: "First Name*" }),
  input({ id: "last_name", autocomplete: "family-name", label: "Last Name*" }),
  input({ id: "email", autocomplete: "email", label: "Email*" }),
  input({ id: "country", autocomplete: "off", role: "combobox", label: "Country*" }),
  input({ id: "phone", type: "tel", autocomplete: "off", label: "Phone*" }),
  input({ id: "resume", type: "file", label: "Attach" }),
  input({ id: "question_10238472101", label: "LinkedIn Profile" }),
  input({ id: "question_10238473101[]", role: "combobox", label: "How did you hear about us?*" }),
  input({ id: "question_10238477101", label: "Earliest Starting Date:*" }),
  input({ id: "question_10238479101", label: "Salary expectation (gross/monthly in EUR)*" }),
  input({ id: "gdpr_retention_consent_given_1", type: "checkbox", label: "By checking this box, I agree" }),
];

const LEVER = [
  input({ type: "file", id: "resume-upload-input", name: "resume", label: "Resume/CV ✱" }),
  input({ name: "name", label: "Full name ✱" }),
  input({ id: "customPronounsTextField", name: "pronouns", label: "Custom" }),
  input({ type: "email", name: "email", label: "Email ✱" }),
  input({ name: "phone", label: "Phone ✱" }),
  input({ id: "location-input", name: "location", label: "Current location" }),
  input({ name: "org", label: "Current company ✱" }),
  input({ name: "urls[LinkedIn]", label: "LinkedIn URL" }),
  input({ name: "urls[X]", label: "X URL" }),
  input({ name: "urls[GitHub]", label: "GitHub URL" }),
  input({ name: "urls[Portfolio]", label: "Portfolio URL" }),
  {
    tag: "SELECT",
    type: "",
    name: "cards[49e5][field0]",
    label: "What University are you attending? ✱",
    options: [
      { text: "Select a university or ...", value: "" },
      { text: "University of Bucharest", value: "ub" },
      { text: "Politehnica University of Bucharest", value: "upb" },
    ],
  },
  input({ name: "cards[49e5][field1]", label: "When are you graduating? Please list the full month and year (e.g. December 2026). ✱" }),
  input({ name: "cards[49e5][field4]", label: "What is your major? ✱" }),
  { tag: "TEXTAREA", name: "cards[49e5][field8]", label: "If applicable, please describe your thesis, research area" },
];

const ASHBY = [
  input({ type: "file", label: "" }),
  input({ id: "_systemfield_name", name: "_systemfield_name", label: "First & Last Name" }),
  input({ type: "email", id: "_systemfield_email", name: "_systemfield_email", label: "Email" }),
  input({ id: "786f2307", label: "Work Location" }),
  input({ id: "4091cf66", label: "Why are you interested in Harmattan AI?" }),
  input({ id: "ff7bf299", label: "How did you hear about us?" }),
  input({ id: "30c1afa4", label: "What are your salary expectations?" }),
  input({ id: "0b51247a", label: "When can you start?" }),
  input({ type: "radio", id: "16d55c1b", label: "Male" }),
  input({ id: "526936a7", label: "Are you willing to relocate to Paris?" }),
  { tag: "TEXTAREA", id: "5a8b0e76", label: "Tell us briefly why you want to join Keyrock." },
  { tag: "TEXTAREA", id: "g-recaptcha-response", label: "" },
];

const filled = (fields) => Object.fromEntries(plan(fields, PROFILE).map((s) => [s.index, s.value]));

test("Greenhouse: name, email, phone and LinkedIn; never country, salary, consent or CV", () => {
  assert.deepEqual(filled(GREENHOUSE), {
    0: "Ana",
    1: "Pop",
    2: "ana.pop@example.com",
    4: "+40 700 000 000",
    6: "https://linkedin.com/in/ana-pop-example",
  });
});

test("Lever: standard fields, the university option and the study questions", () => {
  assert.deepEqual(filled(LEVER), {
    1: "Ana Pop",
    3: "ana.pop@example.com",
    4: "+40 700 000 000",
    5: "Bucharest, Romania",
    7: "https://linkedin.com/in/ana-pop-example",
    9: "https://github.com/ana-pop-example",
    11: "ub",
    12: "June 2027",
    13: "Computer Science",
  });
});

test("Ashby: name, email and work location; every own-words question stays empty", () => {
  assert.deepEqual(filled(ASHBY), {
    1: "Ana Pop",
    2: "ana.pop@example.com",
    3: "Bucharest, Romania",
  });
});

test("a field that already has a value is never overwritten", () => {
  const fields = [input({ id: "email", autocomplete: "email", label: "Email", value: "other@example.com" })];
  assert.deepEqual(plan(fields, PROFILE), []);
});

test("an empty profile value fills nothing", () => {
  assert.deepEqual(plan([input({ name: "urls[Portfolio]", label: "Portfolio URL" })], PROFILE), []);
  assert.deepEqual(plan(GREENHOUSE, {}), []);
});

test("a select is filled only with an option that matches exactly", () => {
  const select = { ...LEVER[11], options: [{ text: "Other", value: "x" }] };
  assert.deepEqual(plan([select], PROFILE), []);
});

test("sensitive questions win over every other rule", () => {
  for (const label of [
    "Gender",
    "Are you legally entitled to work in the country you are applying in?",
    "Select your citizenship(s)",
    "Country of birth",
    "Do you require visa sponsorship?",
    "Are you severely disabled or equivalent to a severely disabled person?",
    "Salary expectation",
    "Email me about future jobs - I consent",
  ]) {
    assert.equal(fieldFor(input({ label })), null, label);
  }
  // Even a field the ATS marks as email is skipped when its label asks for consent.
  assert.equal(fieldFor(input({ type: "email", label: "I agree to receive emails" })), null);
});

test("long labels are questions, not fields", () => {
  const label =
    "Tell us which university course taught you the most, what you built during it, " +
    "and what it changed in the way you work today";
  assert.ok(cleanLabel(label).length > 120);
  assert.equal(fieldFor(input({ label })), null);
  assert.equal(fieldFor(input({ label: "University" })), "university");
});

test("labels in German and French", () => {
  assert.equal(fieldFor(input({ label: "Vorname" })), "firstName");
  assert.equal(fieldFor(input({ label: "Nachname" })), "lastName");
  assert.equal(fieldFor(input({ label: "Prénom" })), "firstName");
  assert.equal(fieldFor(input({ label: "Telefonnummer" })), "phone");
});

// Review on PR #230: a label that only mentions a profile word is a question, and
// an email or phone that is not the student's own contact stays empty.
test("short open-ended questions stay empty", () => {
  for (const label of [
    "Describe your university project",
    "University project",
    "Tell us about your GitHub",
    "Which GitHub project are you proudest of?",
    "Share your portfolio highlights",
    "What did you study at university?",
    "LinkedIn post you liked",
    "School activities",
    "Graduation project title",
    "Phone interview availability",
    "Name of your best project",
    "How many hours a week can you work?",
  ]) {
    assert.equal(fieldFor(input({ label })), null, label);
    assert.deepEqual(plan([input({ label })], PROFILE), [], label);
  }
  assert.deepEqual(
    plan([input({ label: "Describe your university project" })], { university: "University of Bucharest" }),
    []
  );
});

test("another person's or another address's email and phone stay empty", () => {
  for (const field of [
    input({ label: "Previous phone number" }),
    input({ type: "tel", label: "Emergency contact phone" }),
    input({ type: "tel", autocomplete: "tel", label: "Work phone" }),
    input({ type: "email", label: "University email" }),
    input({ type: "email", autocomplete: "email", label: "Student email address" }),
    input({ label: "School e-mail" }),
    input({ type: "email", label: "Reference email" }),
    input({ label: "Alternative email" }),
  ]) {
    assert.equal(fieldFor(field), null, field.label);
  }
});

test("labels that ask for the value itself are still filled", () => {
  const cases = {
    "Phone number": "phone",
    "Mobile": "phone",
    "Your email": "email",
    "Email address": "email",
    "LinkedIn URL (optional)": "linkedin",
    "GitHub profile": "github",
    "Personal website": "website",
    "Please enter your university": "university",
    "Which university do you attend?": "university",
    "What are you studying?": "degree",
    "Field of study": "degree",
    "Expected graduation date": "graduation",
    "When do you expect to graduate?": "graduation",
    "Where are you based?": "location",
    "City": "location",
    "Full name": "fullName",
  };
  for (const [label, key] of Object.entries(cases)) {
    assert.equal(fieldFor(input({ label })), key, label);
  }
});

test("label cleanup and full name", () => {
  assert.equal(cleanLabel("  What is your major? ✱ "), "what is your major");
  assert.equal(coreLabel("what is your major (optional)"), "major");
  assert.equal(valueFor("fullName", { firstName: " Ana ", lastName: "" }), "Ana");
});

test("the CV goes only into the empty CV/resume field", () => {
  assert.equal(resumeIndex(GREENHOUSE), 5); // id="resume", label "Attach"
  assert.equal(resumeIndex(LEVER), 0); // name="resume", "Resume/CV"
  const ashby = [input({ type: "file", id: "_systemfield_resume", name: "_systemfield_resume", label: "Resume" })];
  assert.equal(resumeIndex(ashby), 0);
  assert.equal(resumeIndex([input({ type: "file", label: "CV (PDF)" })]), 0);
  assert.equal(resumeIndex([input({ type: "file", label: "Lebenslauf" })]), 0);
  // Never another file, never a field that already holds one, never a text field.
  for (const field of [
    input({ type: "file", id: "cover_letter", label: "Cover Letter" }),
    input({ type: "file", label: "Upload your cover letter or CV" }),
    input({ type: "file", label: "Transcript" }),
    input({ type: "file", label: "Other documents" }),
    input({ type: "file", name: "resume_additional", label: "Additional resume" }),
    input({ type: "file", label: "" }),
    // Even the ATS's resume id loses when the label says it is another document.
    input({ type: "file", id: "resume", label: "Cover letter" }),
    input({ type: "file", id: "resume", label: "Resume", files: 1 }),
    input({ type: "text", id: "resume", label: "Resume" }),
  ]) {
    assert.equal(resumeIndex([field]), -1, `${field.id || field.name || ""} ${field.label}`);
  }
  // With a cover letter field first, the CV still goes to the CV field.
  assert.equal(resumeIndex([input({ type: "file", id: "cover_letter", label: "Cover Letter" }), GREENHOUSE[5]]), 1);
});

// Greenhouse's education section, as on the Graphcore board (15 Dec 2026).
const EDUCATION = [
  { tag: "INPUT", type: "text", id: "school--0", role: "combobox", label: "School", selected: "" },
  { tag: "INPUT", type: "text", id: "degree--0", role: "combobox", label: "Degree*", selected: "" },
  { tag: "INPUT", type: "text", id: "discipline--0", role: "combobox", label: "Discipline*", selected: "" },
];

test("the school search is the only combobox picked, and only while empty", () => {
  assert.equal(schoolSearchIndex(EDUCATION), 0);
  assert.equal(fieldFor(EDUCATION[0]), null); // never typed into like a text field
  assert.equal(plan(EDUCATION, { university: "University of Bucharest" }).length, 0);
  assert.equal(schoolSearchIndex([{ ...EDUCATION[0], selected: "Other" }]), -1);
  assert.equal(schoolSearchIndex([{ ...EDUCATION[0], id: "school--1" }]), -1); // a second school
  assert.equal(schoolSearchIndex([{ ...EDUCATION[0], label: "Previous school" }]), -1);
  assert.equal(schoolSearchIndex(EDUCATION.slice(1)), -1);
});

test("a school option is picked only when its name is exactly the university", () => {
  const options = ["Polytechnica University of Bucharest", "University of  Bucharest ", "Other"];
  assert.equal(exactOption(options, "university of bucharest"), 1);
  assert.equal(exactOption(["Polytechnica University of Bucharest", "Other"], "University of Bucharest"), -1);
  assert.equal(exactOption(options, ""), -1);
});
