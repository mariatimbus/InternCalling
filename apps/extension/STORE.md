# Chrome Web Store listing

Texts for the developer dashboard. Keep them true to the code: if the extension
starts reading or sending anything new, change this file, the privacy policy and
`tests/manifest.test.js` in the same PR.

## Store listing

- **Name:** InternCalling Autofill
- **Summary (132 characters max):** the `description` in `manifest.json`.
- **Category:** Workflow & Planning (Productivity)
- **Language:** English
- **Visibility for the beta:** Unlisted (installed from the InternCalling site's link)
- **Icon:** `icons/icon-128.png`
- **Screenshots (1280×800, at least one):** a Greenhouse, Lever or Ashby test form
  after "Fill with InternCalling", with test details only (never a real student's).

**Description:**

> InternCalling Autofill fills job application forms on Greenhouse, Lever and Ashby
> with the details from your InternCalling profile: name, email, phone, location,
> LinkedIn, GitHub, website, university, degree and graduation year. When you have
> uploaded a CV to InternCalling, it attaches it to the CV field.
>
> You stay in control: the extension never submits a form, never ticks a box, never
> answers questions about salary, visa, gender or similar, and never overwrites what
> you typed. Every filled field is outlined so you can check it before you apply.
> Once filled, your details and CV are visible to the application site, as if you had
> typed or uploaded them yourself, so fill only applications you mean to send.
>
> Connect it from your InternCalling account, or type your details in the popup.
> "Disconnect" and "Delete my details" remove everything it saved.

## Privacy practices tab

- **Single purpose:** Fill job application forms on Greenhouse, Lever and Ashby with
  the student's own details and CV from their InternCalling profile.
- **`storage`:** keeps the student's details and CV on their own computer
  (chrome.storage.local) and the short-lived sign-in token in memory
  (chrome.storage.session), so the fill button works on application pages.
- **Host permission `https://interncalling-api.vercel.app/*`:** reads the signed-in
  student's profile and CV from the InternCalling API (GET requests only).
- **Content scripts on the Greenhouse, Lever and Ashby application pages:** show the
  fill button and fill the form when the student presses it.
- **Remote code:** No. All code is in the package.
- **Data the extension handles:** personally identifiable information (name, email,
  phone, address/location), and the CV the student uploaded to InternCalling.
  Authentication information: the InternCalling access token, in memory only.
- **Certifications (all true):** data is not sold or transferred to third parties
  (outside the approved use), not used for anything unrelated to the single purpose,
  and not used to determine creditworthiness or for lending.
- **Privacy policy URL:** the page below, once the web app publishes it
  (for example `https://interncalling.vercel.app/privacy`).

## Privacy policy (draft for the web app's /privacy page)

> **InternCalling Autofill: privacy policy**
>
> InternCalling Autofill is a browser extension that fills job application forms with
> your own details. This policy covers the extension only.
>
> **What it reads.** When you connect it from your signed-in InternCalling account,
> the extension reads your profile (name, email, phone, location, LinkedIn, GitHub,
> website, university, field of study, graduation year) and your active CV from the
> InternCalling API. You can also type your details in the extension yourself.
>
> **Where it keeps it.** Only in your browser, on your computer. Your details and CV
> are stored with Chrome's extension storage. The sign-in token is kept in memory and
> is gone when the browser closes. Passwords and refresh tokens are never stored.
>
> **Who gets it.** The extension's only network requests go to the InternCalling API
> to read your own profile. When you press "Fill with InternCalling" on a Greenhouse,
> Lever or Ashby application page, the extension puts your details and CV into that
> page's form. From that moment the application site and its scripts can read them,
> and the site may save or upload them before you submit, under that site's own
> privacy policy. Press the button only on applications you want to send your details
> to. The extension never clicks Submit or submits a form itself, has no analytics or
> advertising, and never sells your data or gives it to anyone other than the
> application page you fill.
>
> **Deleting it.** "Disconnect" removes the token and the details the extension
> copied from InternCalling. "Delete my details" removes everything it saved.
> Removing the extension from Chrome deletes all of it.
>
> **Contact.** interncalling.team@gmail.com
