# InternCalling Autofill (Chrome extension)

After "Apply on official site", a student types the same name, email, phone and
links into every application form. This extension fills those fields on
Greenhouse, Lever and Ashby pages and attaches the student's CV from InternCalling.
**It never submits**: the student checks the form and the CV and presses Submit.

## What it does

1. The student's details (name, email, phone, city, LinkedIn, GitHub, website,
   university, field of study, graduation year) come from their InternCalling
   profile once the site connects the extension (see below). Without a connection
   the student types them in the popup. Either way they are stored only in this
   browser (`chrome.storage.local`); "Delete my details" removes them.
2. On an application page a "Fill with InternCalling" button appears (bottom left,
   away from the reCAPTCHA badge). A click fills the empty fields it recognises and
   outlines them in blue.
3. When the extension is connected, it also attaches the student's CV: the active
   PDF on their InternCalling profile, downloaded at sync time and named
   `First_Last_CV.pdf`. Only into the empty CV/resume field (`resumeIndex` in
   `src/fields.js`), never a cover letter, transcript or other file field.
4. On Greenhouse's education section it searches the School list for the student's
   university and picks it only when an option has exactly that name; otherwise the
   list stays empty. Degree, discipline, dates and every other searchable list are
   left to the student.

Supported pages: `job-boards(.eu).greenhouse.io`, `boards.greenhouse.io`,
`jobs(.eu).lever.co`, `jobs.ashbyhq.com`. They cover the official boards the
ingestion reads (Greenhouse, Lever and Ashby: 140 of the 277 live
postings, about half, on 14 Dec 2026). Arbeitnow postings lead to many different employer sites,
so they are not supported.

## What it never does

- submit a form, tick a checkbox or radio button (consent, yes/no), or put any file
  other than the student's own CV into any field other than the CV field;
- answer questions about salary, gender, ethnicity, disability, citizenship, visa,
  age or "how did you hear about us", or any free-text question;
- pick from a searchable list, apart from the School list above, or guess an
  option that is not exactly the student's value;
- overwrite a field that already has a value;
- send the student's details or CV anywhere. Its only network requests are GETs to
  the InternCalling API (below), never to a job board or anyone else. Filling is
  different: once the student presses "Fill with InternCalling", the details and CV
  are in the page's form, and the application site's scripts can read them (and may
  autosave or upload them) before the student submits, like anything typed by hand.
- keep a password or a refresh token. The access token lives in memory only.

Permissions (checked by `tests/manifest.test.js` in CI): `storage`, network access
to `https://interncalling-api.vercel.app/*` only, and messages from
`https://interncalling.vercel.app/*` only.

## Connecting to InternCalling (`src/sync.js`, `src/background.js`)

The site hands the extension the signed-in student's Supabase **access token**. The
extension reads `GET /api/v1/auth/me` (email, name) and `GET /api/v1/profile` (phone,
links, city, studies) with it and saves the details for the fill button. Then it
reads the active profile CV: `GET /api/v1/workspace/resume` (id, revision, size) and
`GET /api/v1/workspace/resume/{id}/file?revision=N`. It keeps the CV only if it is a
PDF (starts with `%PDF-`) of at most 5 MiB, the API's upload limit; otherwise, or if
the CV cannot be read, the details still sync without it. No CV on the profile
deletes the saved one; "Disconnect" and "Delete my details" delete it too.

- Only `https://interncalling.vercel.app` can send messages (`externally_connectable`,
  and the sender's origin is checked again in code).
- The token goes only to `https://interncalling-api.vercel.app`, as
  `Authorization: Bearer`, without cookies. It is kept in `chrome.storage.session`
  (memory, gone when the browser closes), never in `chrome.storage.local`, never in
  a reply, never logged. A malformed or expired token is refused before any request.
- Access tokens last about an hour. The popup's "Sync from InternCalling" works while
  it lasts; after that the saved details keep working and the site syncs them again
  on the next connect. "Disconnect" deletes the token and the synced details.
- InternCalling decides every detail it has. A detail typed in the popup (one that
  differs from the last sync) fills only a field InternCalling leaves empty, and is
  dropped once the site has its own value. A value that only came from an earlier
  sync is never kept: a link cleared on the site stays cleared.
- The saved details and CV belong to one account (its user id). When another student
  connects in the same browser, the previous student's typed details and CV are
  dropped, even if the new CV cannot be downloaded.

**For the web app (step 3).** The extension ID is fixed by the public `key` in
`manifest.json`, the Chrome Web Store's public key: `ognpcdbhjbmimanibcchekioicbmblik`, the same for the Store
version and for "Load unpacked". From a page on our domain:

```js
// Is the extension installed (and connected)? No reply / lastError = not installed.
chrome.runtime.sendMessage(EXTENSION_ID, { type: "interncalling:status" }, (reply) => {
  // reply: { ok: true, installed: true, version, connected, syncedAt }
});
// "Connect the extension": send the current session's access token.
chrome.runtime.sendMessage(
  EXTENSION_ID,
  { type: "interncalling:connect", accessToken: session.access_token },
  (reply) => {
    // { ok: true, filled: 10, cv: true } or { ok: false, error }, error being one of:
    // "bad_request", "expired", "unauthorized", "unavailable", "forbidden",
    // "cancelled" (Disconnect or a newer connect came first: nothing was saved)
  }
);
// "Disconnect": { type: "interncalling:disconnect" } -> { ok: true }
```

Sending `connect` again later refreshes the saved details. The site does this on
"Apply on official site" only while `status` answers `connected: true`, so after
Disconnect nothing is sent until the student clicks Autofill again. Never send the
refresh token.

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
   choose this `apps/extension` folder. The ID shown must be
   `ognpcdbhjbmimanibcchekioicbmblik`. A copy loaded before 16 Dec 2026 has the old ID
   (`gkejioepnnmmolgiibdpllflhphidbcb`): Remove it and load the folder again, then connect again.
2. Click the extension icon, fill in your details, Save. (Until the site's Connect
   button exists, a connection can be tried from the browser console on
   `https://interncalling.vercel.app` while signed in, with the `connect` message above.)
   After reloading the extension, reload any open application page too.
3. Open an internship from InternCalling that links to Greenhouse, Lever or Ashby
   (for Ashby, open the "Application" tab), press "Fill with InternCalling".
4. Check the fields outlined in blue. Do not submit a test application.

## Tests

```bash
cd apps/extension
npm test
```

No dependencies: Node's built-in test runner (Node 22+).

- `tests/fields.test.js`: fields of real forms read on 9 Dec 2026 (Isar Aerospace on
  Greenhouse, Woven by Toyota on Lever, Harmattan AI and Keyrock on Ashby).
- `tests/sync.test.js`: the connection, with a fake API and fake storage: other
  sites refused, token only in session storage and only sent to our API, expired or
  rejected tokens save nothing.
- `tests/manifest.test.js`: the permissions above and the fixed extension ID.
- `tests/popup.test.js`: the real popup, wired to the service worker.
- `tests/store-package.test.js`: the Chrome Web Store zip (below).

## Publishing (Chrome Web Store)

The listing texts, the privacy answers and a privacy policy draft are in
[`STORE.md`](STORE.md). The developer account (one-time 5 USD fee) and the upload are
done by a person, under the project's account, after Maria agrees.

1. Raise `version` in `manifest.json` and `package.json` (tests check they match).
   The Store refuses a version it already has.
2. From an up-to-date `main`:

   ```bash
   cd apps/extension
   npm test
   npm run package:store   # writes dist/interncalling-autofill-<version>.zip
   ```

   The zip holds `manifest.json`, `src/` and `icons/` only. Its manifest has no
   `key`: the Store refuses one and gives the extension its own ID. `dist/` is not
   committed.
3. Upload the zip in the Chrome Web Store developer dashboard, fill in the listing
   and privacy tabs from `STORE.md`, choose "Unlisted" for the beta, submit.
4. The ID: the Store gave the extension `ognpcdbhjbmimanibcchekioicbmblik`. Its public key
   (dashboard → Package → View public key) is the `key` in `manifest.json`, so "Load
   unpacked" has the Store's ID too and the web app knows one ID only.
   `tests/manifest.test.js` checks it. The private key stays with the Store.

Icons (`icons/`) are the site's logo (`apps/web/public/interncalling-logo.jpeg`):
the whole logo at 128 px, the sun at 48 px, its face at 16 and 32 px, where the
handwriting cannot be read.

## Planned (agreed with the team on 14 Dec 2026)

Each in its own PR:

1. Done (#231): profile phone, LinkedIn, GitHub and website fields.
2. Web app (Bianca): an "Autofill with the InternCalling extension" button in a job's
   detail panel, next to "Apply on official site", shown only when the job's link is
   on a board listed in `content_scripts.matches`. It sends the `connect` message
   above, then opens the official link.
3. Done (this PR): the extension reads the details from the API with that token.
4. Done (this PR): attach the student's active profile CV
   (`GET /api/v1/workspace/resume/{id}/file`, the PDF shown on the profile page).

Steps 1, 3 and 4 get a security review from Maria. The "never" list above still holds,
with the one exception above: the student's own CV goes into the CV field.
