# InternCalling Autofill (Chrome extension)

After "Apply on official site", a student types the same name, email, phone and
links into every application form. This extension fills those fields on
Greenhouse, Lever and Ashby pages. **It never submits**: the student checks the
form, adds the CV and presses Submit.

## What it does

1. In the extension popup the student saves their details once: name, email,
   phone, city, LinkedIn, GitHub, website, university, field of study, graduation.
   They are stored only in this browser (`chrome.storage.local`). "Delete my
   details" removes them.
2. On an application page a "Fill with InternCalling" button appears. A click
   fills the empty fields it recognises and outlines them in blue.

Supported pages: `job-boards(.eu).greenhouse.io`, `boards.greenhouse.io`,
`jobs(.eu).lever.co`, `jobs.ashbyhq.com`. They cover the official boards the
ingestion reads (Greenhouse, Lever and Ashby: 140 of the 277 live
postings, about half, on 14 Dec 2026). Arbeitnow postings lead to many different employer sites,
so they are not supported.

## What it never does

- submit a form, upload a file or tick a checkbox or radio button (consent, yes/no);
- answer questions about salary, gender, ethnicity, disability, citizenship, visa,
  age or "how did you hear about us", or any free-text question;
- overwrite a field that already has a value;
- send data anywhere: no network requests, no account, no server. The only
  permission is `storage`.

## How fields are recognised (`src/fields.js`)

Pure functions, tested without a browser:

1. Attributes the ATS sets itself: `autocomplete="given-name"`, Greenhouse
   `id="first_name"`, Lever `name="urls[LinkedIn]"`, Ashby `_systemfield_name`.
2. Otherwise the label text ("LinkedIn Profile", "What is your major?"), only for
   labels up to 120 characters; longer labels are questions for the student.
3. A select (Lever's university picker) is filled only with an option whose text
   is exactly the saved value.

Ashby and the new Greenhouse boards are React apps, so `src/content.js` sets the
value through the native setter and fires `input`/`change` events, as typing would.

## Try it

1. Chrome → `chrome://extensions` → turn on Developer mode → "Load unpacked" →
   choose this `apps/extension` folder.
2. Click the extension icon, fill in your details, Save.
3. Open an internship from InternCalling that links to Greenhouse, Lever or Ashby
   (for Ashby, open the "Application" tab), press "Fill with InternCalling".
4. Check the fields outlined in blue. Do not submit a test application.

## Tests

```bash
cd apps/extension
npm test
```

No dependencies: Node's built-in test runner (Node 22+). The fixtures are the
fields of real forms read on 9 Dec 2026 (Isar Aerospace on Greenhouse, Woven by
Toyota on Lever, Harmattan AI and Keyrock on Ashby).

## Planned (agreed with the team on 14 Dec 2026)

This first version keeps the student's details in the browser. Next, each in its own PR:

1. Profile: phone, LinkedIn, GitHub and website fields (Supabase migration and API).
2. Web app: a "Connect the extension" button in Settings that hands the extension the
   signed-in student's access token, from our own domain only (`externally_connectable`).
3. Extension: read the details from `GET /api/v1/profile` with that token.
4. Extension: attach the student's CV from `GET /api/v1/cv/{id}/file` to the form.

Steps 1, 3 and 4 get a security review from Maria. The "never" list above still holds,
except that step 4 attaches the student's own CV.
