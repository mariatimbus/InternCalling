---
name: "InternCalling"
description: "A light, readable opportunity workspace for students."
colors:
  pale-blue: "#c0c9e5"
  lavender-blue: "#b2bcdc"
  electric-blue: "#2862cf"
  cobalt-blue: "#2e46aa"
  royal-blue: "#1f3ca3"
  indigo: "#142a7b"
  violet: "#4a3f74"
  navy: "#29263b"
  warm-white: "#fffbf0"
  background: "color-mix(in srgb, var(--color-warm-white) 78%, var(--color-pale-blue))"
  elevated: "color-mix(in srgb, var(--color-warm-white) 88%, var(--color-pale-blue))"
  nav-track: "color-mix(in srgb, var(--color-warm-white) 72%, var(--color-pale-blue))"
  line: "color-mix(in srgb, var(--color-lavender-blue) 45%, var(--color-warm-white))"
  danger-surface: "#fff1f2"
  danger-border: "#be123c"
  danger-foreground: "#881337"
typography:
  display:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "clamp(2.125rem, 1.43rem + 3.05vw, 4rem)"
    fontWeight: 700
    lineHeight: 1.06
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "clamp(1.75rem, 1.4rem + 1vw, 2.25rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  section:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.24
    letterSpacing: "-0.026em"
  card:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.016em"
  body:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.9375rem"
    lineHeight: 1.65
  metadata:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.8125rem"
    lineHeight: 1.45
  control:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4285714286
  label:
    fontFamily: "\"Segoe UI\", \"Helvetica Neue\", Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.3333333333
rounded:
  control: "0.5rem"
  card: "0.875rem"
  panel: "1rem"
  badge: "0.375rem"
  sidebar-panel: "0.75rem"
spacing:
  "1": "0.25rem"
  "1.5": "0.375rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
  "7": "1.75rem"
  "8": "2rem"
  "9": "2.25rem"
  "12": "3rem"
components:
  button-primary:
    backgroundColor: "{colors.electric-blue}"
    textColor: "{colors.warm-white}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1rem"
  button-primary-hover:
    backgroundColor: "{colors.royal-blue}"
  button-secondary:
    backgroundColor: "{colors.warm-white}"
    textColor: "{colors.navy}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1rem"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.violet}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1rem"
  field:
    textColor: "{colors.navy}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
  badge-neutral:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.violet}"
    typography: "{typography.label}"
    rounded: "{rounded.badge}"
    padding: "0.25rem 0.5rem"
  badge-accent:
    textColor: "{colors.royal-blue}"
    typography: "{typography.label}"
    rounded: "{rounded.badge}"
    padding: "0.25rem 0.5rem"
  opportunity-card:
    backgroundColor: "{colors.warm-white}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "1rem"
  navigation-item:
    textColor: "{colors.violet}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0.625rem 0.75rem"
---

# Design System: InternCalling

## Overview

**Creative North Star: "The Student Workspace"**

InternCalling presents opportunities and personal experience as readable documents. Warm-white surfaces sit on a pale-blue tinted ground; navy text and violet supporting copy keep the hierarchy quiet, with blue reserved for actions and selection. The existing name and logo remain the identity anchors.

The interface favors comparison and editing: clear titles, recognizable organization marks, small factual labels, structured detail sections and a CV-style profile. It is a light Operate interface with restrained borders, generous spacing and no decorative gradients or background animation; the one exception is the landing page motion described under Motion and Icons.

**Key Characteristics:**
- Light document surfaces and flat borders.
- Consistent logo, title, company and fact hierarchy.
- Compact controls with visible keyboard focus.
- Responsive lists, detail drawers and profile sections.

## Colors

A restrained blue identity supports warm document surfaces and legible dark text. Frontmatter contains each distinct primitive or mixed surface once; semantic aliases remain in `apps/web/src/app/globals.css`.

### Primary

- **Electric blue:** primary actions and progress; royal blue supplies primary hover, active links and accent text.
- **Cobalt blue:** keyboard focus outlines and the display accent utility. Indigo supplies deeper accent hover and selection text.

### Secondary

- **Violet:** metadata, field labels and secondary navigation text.
- **Pale blue / lavender blue:** surface mixing, selection fill and borders; these are accents rather than light-background reading text.

### Neutral

- **Warm white:** surface, card, logo surface and text on primary actions.
- **Navy:** foreground and body copy.
- **Background / elevated / navigation track / line:** the distinct mixed values in frontmatter are the canonical surface and separator recipes. Keep their CSS color-mix expressions intact.
- **Danger surface / border / foreground:** reserved error treatment; do not turn these into a second brand palette.

**The Semantic Color Rule.** Use semantic application color utilities; keep the brand primitives centralized in globals.css.

## Typography

One sans-serif stack serves interface headings, reading text and labels. The existing logo remains separate artwork. Frontmatter records the shared utility sizes at their base breakpoint; these are interface roles, not a requirement for a new editorial display face.

- **Display:** large introductory utility; fluid size and tight spacing from the display token.
- **Headline:** fluid page title utility.
- **Section:** section headings increase to `1.25rem` at `640px`; the profile document and its sidebar explicitly use `1.125rem` with `1.5` line height.
- **Card:** opportunity titles increase to `1.125rem` at `640px`.
- **Body:** reading copy uses the body role; extended profile biography is constrained with `max-width: 65ch`.
- **Metadata / control / label:** compact supporting facts, buttons and chips. Inputs use `1rem` on small screens and `0.875rem` from `640px`.

The body enables font features `cv11` and `ss01`. Preserve natural sentence case and wrapping; do not force long organization or opportunity names onto one line.

## Layout

The public frame centers a maximum `80rem` container with horizontal padding of `1.5rem`, `2.5rem` from `640px`, and `3.5rem` from `1024px`. The header and footer use that container; `<main>` uses the `public-grid` utility, which places each page section in the same column and lets a `full-bleed` child (the landing company band) span the full width without `100vw` or sideways scrolling. Opportunity listings use full-width rows. The workspace occupies the dynamic viewport height, with a fixed frame and independently scrolling main region. Its persistent navigation appears at `1024px`, measuring `14rem`, then `15rem` from `1280px`; the user can collapse it to a `4.5rem` icon rail, and the main region takes the freed width. The header has a minimum height of `4rem`.

Use the quarter-rem spacing rhythm in frontmatter. Cards use `1rem` padding, increasing to `1.25rem` in comfortable layouts at `640px`. Profile content centers within `80rem`; the CV document has `1.5rem` padding, increasing to `2rem` at `640px`. Its sections use separators and `1.75rem` vertical padding rather than nested cards. At `1024px`, profile tools occupy a `19rem` sidebar beside the document; the column gap grows from `2rem` to `3rem` at `1280px`.

In the jobs workspace, the split view begins at `1280px` and opens on demand: until a card is chosen the list takes the full width, with no empty column or placeholder. Choosing a card opens the reader beside the list, which narrows with a short (`200ms`) width transition applied only through `motion-safe:`; the clicked card keeps its place on screen. The reader's Close button ("Close details"), Escape, or a second click on the selected card close it, the list returns to full width and focus returns to that card. The selected card stays marked while the reader is open. The left column contains the page heading, search and filter controls, tabs, result counts and opportunity list. The selected detail reader begins alongside the heading in the right column, so the search controls do not consume its vertical space. The reader is sticky with a `1.5rem` top offset and height `calc(100dvh - 10rem)`; its body scrolls independently and its apply/save footer remains visible. Below this breakpoint, retain a single list with the detail drawer, which has its own Close button and Escape handling.

Below desktop navigation, use the existing modal navigation drawer. Detail content also uses a drawer on narrow screens. Flex wrapping, minimum-width zero and safe text wrapping preserve usability when facts or titles are long. Keep route-specific list/detail composition in the surface brief rather than imposing it on every screen.

## Elevation & Depth

The shared controls, opportunity cards and profile document are flat. Warm surfaces, subtle mixed separators and light blue selection fills convey grouping. Drawers use a translucent background-colored backdrop and native dialog layering. The workspace information popover uses border and stacking rather than a decorative shadow.

**The Flat Surface Rule.** Separate content with surface tone, spacing and fine borders rather than decorative shadows.

## Shapes

Controls have modest curves; opportunity cards are gently rounded, and drawers use the panel radius on their exposed edge. Chips use the smaller badge radius. Profile sidebar panels have their own slightly tighter radius. Profile document sections remain square and borderless internally except for top separators. Circular geometry is reserved for identity marks, progress indicators and timeline nodes. Preserve these contextual differences rather than turning every section into a pill or card.

## Components

### Buttons

Clear text actions with three levels of emphasis: primary uses electric blue and warm-white text, secondary uses a warm surface and a light border, ghost uses transparent fill with violet text. All share the control radius and medium label weight. Default controls have a `2.75rem` minimum height; small controls use `2.5rem`. Primary hover darkens to royal blue; secondary and ghost hover use elevated fill. Disabled controls use half opacity and a blocked cursor. The shared button does not add motion automatically.

Global keyboard focus is a cobalt outline (`2px`, offset `4px`). Preserve native button semantics and a visible accessible name for icon-only actions.

### Chips

Non-interactive factual labels use elevated fill and violet text. Accent labels use a ten-percent primary tint and royal-blue text. Labels wrap within available space; they do not replace actionable filters.

### Cards / Containers

Opportunity cards use warm-white fill, a fine mixed line border and the card radius. Hover strengthens the border. Selection uses the primary border and five-percent primary fill. Comfortable cards group the organization mark and heading above a separated fact row; compact cards keep the logo/title/company grouping while wrapping facts and actions. Description snippets are clamped to preserve scanning. Full detail sections remain readable rather than adopting the snippet clamp.

### Inputs / Fields

Controls use the control radius, lavender border, sixty-percent background fill and a minimum `2.75rem` height. Supporting labels use the metadata role. Hover strengthens the border; focus uses cobalt. Field errors combine a message and invalid border state; destructive error panels can use the danger palette. Disabled inputs use half opacity. Keep labels and hint/error associations when composing fields.

### Search Bar

Every page search (Explore, Companies, Jobs) uses `SearchBar` (`components/ui/search-bar.tsx`), variant A of `docs/design/search-bar-mockup.dc.html`.
- **Shape:** one warm-white outline with a lavender border, rounded-full from `640px`, `3.375rem` high (44px controls, a 4px inset and the border). Its controls have no border or outline of their own.
- **Zones, in order:**
  - the search zone (search icon and input), the only part that grows (`flex-1 min-w-0`);
  - on pages that filter by country (Explore), a thin vertical divider, then the country zone: a location pin and a select in a fixed `14rem` zone that does not shrink;
  - the blue Search pill at the end, inside the outline.
- **Focus:** focusing any control gives the whole bar the cobalt focus border and a four-pixel cobalt ring at twenty percent (`focus-within:`). The Search button keeps the global focus outline.
- **Below `640px`:** the zones stack inside the same outline, the divider turns horizontal, and Search spans the full width underneath.
- **Accessibility:** the input and the select have screen-reader labels; the icons are decorative. Every target is at least `2.75rem` high.
- **Without JavaScript:** the bar is a GET form (`?q`, plus `country` and the page's hidden filters). A control outside the bar joins it through `form={searchBarFormId(id)}` ("Sort by" on Companies).
- **Beside the bar:** controls next to it (Filters on Jobs, Sort by on Companies) use `SEARCH_BAR_HEIGHT`, so they match its height from `640px`. Below `640px` they sit under it.
- **Width rule:** never set a fixed width on top of the `w-full` field class, and never let a `w-full` control sit as a flex sibling of the search field. That combination squeezed the Explore search field to about 70px, with its icon over the text.

### Navigation

The desktop sidebar pairs outline icons with sentence-case text. Active destinations use a ten-percent primary tint, royal-blue text and a semibold label. Inactive navigation uses violet; hover uses elevated fill and navy. Use `aria-current="page"` for the active destination.

**Collapsible desktop rail.** A toggle at the top of the sidebar collapses it to an icon rail and expands it again. When expanded, the toggle sits at the right of the logo row; when collapsed, it is centred below the logo mark. It is a `2.5rem` ghost icon button with the same `panel-left` icon in both states (a rounded panel with a thin bar near its left edge, drawn in the shared outline icon set). It names its action ("Collapse sidebar" / "Expand sidebar") and reports `aria-expanded` and `aria-controls`; in the rail it also shows the tooltip. In the rail:
- each destination shows only its icon, centred; the page name stays inside the link as its accessible name and appears as a navy tooltip with warm-white text on hover and keyboard focus;
- the active destination keeps its tint and `aria-current`;
- the logo shows only its mark;
- the account section becomes two rail items with tooltips: the avatar ("Account", with the saved full name in the tooltip, else the email) and an icon-only Sign out (`sign-out` icon, accessible name "Sign out") that runs the same action as the full button and shows its error beside the rail;
- About InternCalling shows the small logo as its icon, with the tooltip.

**Logo and About.** In the sidebar and the mobile drawer the logo leads to `/jobs` ("InternCalling, go to Jobs"), not to the landing page. The landing page is the "About InternCalling" row:
- it has the same height, hover and rail centring as the other rows;
- it starts with the small logo in a `1.25rem` circle and ends with a discreet `↗` (decorative, hidden in the rail);
- it sits after the menu, above the account section, and a thin line separates it from the menu.

**Account avatar** (`AccountAvatar`, `components/navigation/account-avatar.tsx`). It shows, in order:
1. the Google or LinkedIn profile picture from `user_metadata` (`avatar_url`, then `picture`);
2. else the initial of the saved full name (Profile), else of the email, in a pale-blue circle;
3. else the profile icon.

A picture that fails to load falls back to the initial. Pictures are accepted only over https from `lh3.googleusercontent.com` and `media.licdn.com` (`lib/account-avatar.ts`); `next.config.ts` allows exactly these hosts for `next/image`. There is no CSP. The avatar is decorative; its link names it. When the account has no email address, the server passes `emailAddress: null`, and the "Your account" label stays where text is shown.

`ProfileAvatarLink` is the avatar as a round `2.75rem` link to `/profile`, named "Your profile", with a navy tooltip under it on hover and keyboard focus. The Jobs header uses it at every width in place of the text link, and the public header uses it for a signed-in student.

The width changes with a short (`200ms`) transition applied only through `motion-safe:`. The state is remembered in localStorage and mirrored as `data-sidebar="collapsed"` on `<html>`, which the `sidebar-collapsed:` variant styles. An inline script applies it before the first paint, so a collapsed rail never flashes open. The variant only matches inside the desktop rail; the mobile drawer always shows full labels and has no toggle. Segmented navigation uses a mixed track, warm-white active surface and a `2.75rem` minimum hit area; its focus outline sits closer to the control (`1px` offset).

Mobile navigation opens in the existing native dialog drawer, preserving Escape handling and focus restoration. Public navigation retains the logo and essential links, with secondary desktop links hidden on smaller screens.

**Public pages for a signed-in student.** The landing page, Explore and Companies use the same per-request session check as `/companies` (`lib/company-viewer.ts`: `getPublicViewer` for the header and the landing page, `getCompanyViewer` for the company pages, both read from one cached account lookup).

For a student with a completed profile:
- the header shows the avatar link and a primary "Go to your jobs" button (to `/jobs`, visible at every width) instead of "Sign in" and "Open workspace". "Home" stays;
- the landing hero's second button reads "See your matches" and leads to `/jobs`, instead of "Create a free account".

For a signed-in student whose profile is unfinished:
- the header shows the avatar link and the same primary button, reading "Finish your profile" and leading to `/onboarding`;
- the landing hero's second button reads "Finish your profile" and leads to `/onboarding`;
- the company pages stay on the public version, without scores.

Nothing redirects. Visitors, and accounts that cannot be loaded, keep the public menu with "Sign in".

**Account pages** (sign-up, sign-in, forgot-password, reset-password) share one layout. Its "Back to home" is an outlined pill with a left arrow in a primary circle before the text, mirroring the landing page's "View all" pill. On hover it fills with the primary color, and the arrow slides `3px` to the left (only through `motion-safe:`).

### Selected Detail Reader

The desktop reader uses the panel radius, warm-white surface and fine separator border. Keep its scrollable body separate from the non-shrinking action footer: source requirements and longer descriptions scroll while apply/save actions stay available. Align the reader with the start of the list column, including its heading and controls, rather than starting below the search interface. The same detail content opens in a drawer below the split-view breakpoint.

### Autofill Extension

In the workspace, an open posting whose official link is a Greenhouse, Lever or Ashby form (`AUTOFILL_HOSTS` in `apps/web/src/lib/extension.ts`, the same hosts as the extension's `content_scripts.matches`) gets one more footer action beside "Apply on official site": a secondary pill button, "Autofill with the InternCalling extension". It opens the official link in a new tab and hands the extension the session's access token; this click is the explicit connect. "Apply on official site" also refreshes the extension's details quietly, but only while the extension reports `connected: true`: after Disconnect in the extension popup, not installed or no answer, it sends nothing and the link opens exactly as before. Under it, one `metadata-text` line in a status region reads "On the application page, click Fill with InternCalling."; while the details are sent it reads "Sending your details to the extension…", and a refused connect replaces it with a short `text-danger-foreground` message (expired session, InternCalling unreachable, or a generic fallback). The official link stays usable in every case. When the extension does not answer, the button is replaced by "Install the extension to fill this form automatically." and a "How to install" link to the public `/extension` page (install and use steps for students, plus what the extension never does). The public footer links to that page as "Browser extension", right after "Privacy" in the same `nav` labelled "Footer" and in the same style (see Privacy Page).

Nothing about the extension renders for visitors on public pages, in Safari or Firefox, on closed postings, on other application sites, or on any origin other than `NEXT_PUBLIC_INTERNCALLING_EXTENSION_ORIGIN` (default `https://interncalling.vercel.app`, the only origin the extension answers), so localhost and preview deployments never show a false install prompt. The status check runs after mount, and nothing shows while it waits.

### CV Document

The profile document is one warm-white bordered surface. Section headings and thin separators establish the CV structure. Experience entries use a fine vertical timeline and outlined circular nodes; completion and profile insights remain separate sidebar panels. PDF management belongs to the dedicated Resumes page. Retain edit, loading, empty and failure states without filling missing personal information with sample facts.

**Profile tabs.** One tab per profile section, in page order: Overview, Education, Experience, Skills, Projects, Certificates, Honours & Awards, Languages and Publications (`ProfileSectionTabs`). They stay stuck to the top of the scroll area while the profile scrolls. The workspace scrolls inside `<main>`, not the window, so they stick to `<main>` and the observer watches `<main>`.
- The tabs, the sections the observer watches and the section ids on the page all come from one list, `PROFILE_SECTIONS` in `lib/profile-scroll.ts`. The hub renders its groups from that list (`PROFILE_GROUPS`), so a new section cannot be left without a tab: a missing entry is a type error.
- They sit on the page background with a thin line under them, spanning the page gutters. Below the width they need, they scroll sideways without a visible scrollbar. When the marked tab changes, only the tab row scrolls sideways to show it with `16px` beside it, smoothly only when motion is allowed. This uses the row's own `scrollTo`, not `scrollIntoView`, which would also scroll `<main>` and cut short a click's smooth scroll.
- The tab of the section in the reading band is marked with `aria-current="true"`, semibold foreground text and a `2px` primary underline that covers the line. The band runs from `24px` under the tabs to `45%` of the scroll area (IntersectionObserver); between sections the last tab stays marked.
- The profile adds no space after its last section: the page ends with its usual padding. There is no spacer, bottom padding or minimum height to let the last sections rise under the tabs.
- Instead, once the scroll area reaches its end, the last section on screen under the tabs is marked, because the last sections can never reach the reading band. A tab click on a section that cannot rise under the tabs scrolls as far as it can (to the end), and the clicked tab stays marked while the page stays at its end with that section on screen.
- On /profile the scroll area (`<main>`) has `scroll-padding-top: calc(var(--profile-tabs-height) + 1rem)`, with `--profile-tabs-height: 2.75rem` defined once for the page and its `<main>`. Anything brought into view (a tab's section, a focused control, `scrollIntoView`, an anchor) stops `1rem` under the tabs, never behind them (WCAG 2.4.11 Focus Not Obscured). The sections set no `scroll-margin-top`, which would add to the padding.
- A click scrolls the section to `1rem` under the tabs and moves focus to it, as a native anchor would. The scroll is smooth only when motion is allowed. The clicked tab stays marked until the scroll ends. Without JavaScript the tabs are plain anchors with the same offset.

**Full name.** The student's name is the profile `full_name`, editable in Profile. It is the first field of the profile form and the title of the Profile details card, above the headline ("Add your full name" in muted text when empty). Both onboarding flows ask for it first and require it: quick onboarding at the top of the Studies step, the step-by-step flow as its own first step. It is prefilled with the name from the CV, else the account name (`full_name`, else the LinkedIn/Google `name`), else left empty.
- A CV reimport proposes the CV's name like any other field, but when a name is already saved the proposal starts unticked, so a saved name never changes without the student choosing it.
- The sidebar names the account with it (the rail tooltip "Account: …" and a line above the email in the expanded account section), and the avatar uses its initial, each falling back to the email.
- Tailored CV and cover letter file names use the saved name, read from the API profile by the download proxy, never the sign-in metadata.

**Graduation year.** Onboarding, quick onboarding, the profile editor and the CV review ("Proposed Graduation year") ask for the graduation year with one native select (`GraduationYearSelect`, `components/ui/graduation-year-select.tsx`), never a number field whose arrows start at 1900.
- It opens on an empty "Select year" option, then lists the years from six before to eight after the current year, ascending. The current year is read at render.
- A saved or CV value outside that range stays in the list, so it is never lost; the existing validation still decides whether it is accepted.
- In the CV review the year proposed from the CV shows selected, even outside the range. The other proposed fields stay text.
- The field name and the value sent to the API are unchanged. It is required where it was (both onboarding forms) and optional in the profile editor.

**Profile column.** From `1024px` the right column (Profile completion, Contact & links) sticks `1.5rem` under the tabs, but only while all of it fits in the scroll area's height with a `24px` gap below. A taller column (an open form, a short screen) scrolls with the page, so nothing is out of reach. The check is repeated when the column or the scroll area changes size (a collapsed sidebar, a resized window). Below `1024px` the column is never sticky.

**Contact & links.** Phone, LinkedIn, GitHub and website are profile fields (`phone`, `linkedin_url`, `github_url`, `website_url`), saved with `PATCH /api/v1/profile` and read from `GET /api/v1/profile`. They are never written to the account metadata.
- The form: the profile editor shows them in a "Contact & links" group after Location; quick onboarding asks for them in their own "Contact & links" step after Studies. Phone (`type="tel"`, `autocomplete="tel"`), LinkedIn and GitHub are required, website is optional.
- Required is a form rule only (the API keeps all four optional). The label shows an accent asterisk (`aria-hidden`, via `Input requiredMark`), the control has `required`, and Save or Next checks them first, with the message under the field.
- The form accepts the simple forms the API accepts: "ana-pop" or "github.com/ana-pop", a LinkedIn link with or without `https://`, a website without a scheme, a phone with 6–15 digits and `+`, spaces, `- . ( )`. It is never stricter than the API. A value the API refuses (422) is shown under its field, with the same messages.
- The card: a read-only "Contact & links" card in the profile column, with an Edit button that opens the profile form at Phone. The phone is a `tel:` link. The links read "LinkedIn · username", "GitHub · username" and "Website · domain" on one line, with the username taken from the URL (a trailing slash, `www.`, query strings, fragments and a missing protocol are all accepted; the domain is shown when no username can be read). A long name ends in an ellipsis instead of breaking over two lines. The full URL stays in `href` and in the hover title, the link opens a new tab with `rel="noopener noreferrer"`, and screen readers hear that it opens an external site. An empty field shows a muted prompt ("Add your phone number").
- Transitional: while a profile has no LinkedIn or GitHub, the old metadata links (`profile_linkedin_url`, `profile_github_url`) prefill the form and the card, and the next Save writes them to the profile. This is read-only and is removed once the metadata copy has run in production (TODO in `lib/profile-contact.ts`).

### Settings: Danger zone

The last section of Account settings is "Danger zone" (`components/settings/delete-account.tsx`), a panel with a thin danger-colored border (`border-danger-border`), one sentence and a secondary "Delete account" button. It is the only danger accent on the page; buttons keep the brand colors.
- The button opens a centered native modal dialog (`showModal`, dimmed backdrop, panel radius) with the same rules as `Drawer`: `aria-labelledby`/`aria-describedby`, Escape closes it, and focus returns to the button. Focus starts on **Cancel**, the safe choice.
- The dialog lists what is deleted (profile and skills, uploaded CVs, tailored CVs and cover letters, applications and notes, saved searches) and says it cannot be undone. The student types their account email into a labelled field; **Delete my account** stays disabled until it matches (trimmed, any case).
- While deleting, both buttons are disabled and a status line says "Deleting your account…". Errors show inline in an alert inside the dialog, and the account stays signed in.
- On success the page sends `interncalling:disconnect` to the extension (ignored when it is missing), clears the local Supabase session and replaces the page with `/?account-deleted=1`, where the home page shows "Your account was deleted." in a status line above the hero.

### Resume Library

Use a warm-white table with filename and file icon leading, subdued metadata columns and a native row-action disclosure. Add/Replace opens an inline PDF picker. Keep private access and removal confirmation explicit. On mobile hide secondary columns and show the upload date alongside the filename. Display confirmed metadata and the actual supported count; do not invent slots, target titles or analysis status. Optional profile import lives in its own disclosure below the library.

**Tailored for jobs** (`components/resumes/tailored-documents.tsx`, `id="tailored"`) sits below the uploaded CVs and lists every CV and cover letter generated for a job, newest first (the API keeps the latest 100).
- Each document is a card in the library's style (warm-white surface, `border-line`, card radius): a CV or Cover letter badge (accent for a CV, neutral for a letter), the job title as the card title, the organization in muted text, and "Generated <date>" with the same date helper as the uploaded CV (`resumeDate`, "14 Dec 2026"). Cards sit two to a row from `768px`, one below.
- **Download** is a same-origin link to the proxy (`download` set to the stored file name); the session cookie authenticates, so no token appears in a URL. **Delete** opens an inline confirmation group in the library's removal style ("Delete this CV?", Keep / Confirm delete); Keep returns focus to Delete, a successful delete removes the card and announces it in a status line, and a failure shows an alert inside the card.
- Loading, a failed load (alert with Try again) and the empty state ("Generate a tailored CV from any job to keep it here.", dashed box) are all explicit.
- After generating a PDF in a job's ATS panel, a short note under the buttons says "Saved in Resumes" and links to `/resumes#tailored`. It appears only when the API confirms the copy was saved (`X-Document-Id`).

### Public Explore

`/explore` follows `docs/design/explore-mockup.dc.html` (desktop) and `explore-mobile-mockup.dc.html` (mobile). It keeps its URLs (`?q`, `type`, `country`, `remote`) and the public API, and every control works without JavaScript (GET forms and links). The filter helpers live in `lib/explore-filters.ts`.
- **Header:** "Explore opportunities", a subtitle built from the real counts (open roles and countries), and a flat "See your match score" card linking to `/jobs`.
- **Filter panel:** a bordered band that stays at the top from `1024px` (`lg:sticky`). On desktop it holds:
  - the shared search bar with its country zone (see Search Bar), the same bar at every width;
  - type pills with real counts (only types with postings), then a "Remote only" pill;
  - a "Popular countries" row with the five countries with the most postings.

  Pills are rounded-full links, `2.75rem` high. The selected pill carries `aria-current="true"`, fills with the primary color and clears its filter when clicked. There are no hidden checkboxes.
- **Results bar:** the total in an `aria-live` heading, then removable filter tags. Each tag is a link that drops only its parameter, labelled "Remove filter …", with an × icon; a "Clear all" link follows (it keeps the sort). "Sort by" sits on the right (`ExploreSort`): a native select with Newest first (the default), Deadline soonest and Company A–Z, sent to the API as `sort=recent|deadline|company`. It is a GET form to `/explore` that carries the keyword, type, country and remote as hidden fields, so the order is a URL parameter like every filter and "Newest first" leaves no parameter. With JavaScript a choice submits at once (`next/form`, scroll kept); without it a `<noscript>` "Sort" button submits. Every filter link, the search bar, the mobile sheet and infinite scroll keep the chosen sort.
- **Results:** compact tiles (`PublicOpportunityCard compact`, with the shared `liftOnHover`) in a grid of three, two or one columns, with the same one-time `Reveal` as the landing page.
- **Empty state:** a dashed box. With filters set it says "No opportunities match these filters" and has a "Clear all filters" button. Without filters it says "No opportunities available yet" and has no action.
- **Closing note:** the official-source note closes the page.
- **Mobile (below `1024px`):**
  - the search bar (zones stacked below `640px`), then a "Filters" button with the number of active filters (type and remote; the country is in the bar and is not counted);
  - type pills in a horizontal scroller;
  - the button opens `Drawer size="sheet"`, a native dialog that rises from the bottom (`85dvh` at most, panel radius on its top edge, a `0.25s` slide applied only through `motion-safe:`). It traps focus, closes on Escape and on Close, and returns focus to the button. The sheet is a GET form with a visible "Remote only" checkbox, "Clear all" and "Show results". It has no country select, because the country is chosen in the search bar; it carries the keyword, type and country along as hidden fields;
  - a `<noscript>` form offers "Remote only" without JavaScript (the search bar already works without it).

Infinite scroll (`InfiniteScrollTrigger`, shared by Explore and Jobs) loads the next page by itself as the list end nears. Normally there is no button, only a status line with "Loading more opportunities…" beside a small spinner that turns only through `motion-safe:`. After an error it shows an alert and a "Try again" button. Where IntersectionObserver is missing, a "Load more opportunities" button remains as the fallback.

### Privacy Page

`/privacy` (public route group, header and footer as on every public page; open to visitors and signed-in students, indexable) holds the InternCalling Autofill privacy policy for the Chrome Web Store. It is plain reading text: the `page-title` heading, a "Last updated" line in `metadata-text`, then `reading-text` paragraphs (`1rem` from `640px`) in a `65ch` column, each topic led by its bold title, with no cards, icons or decoration. The contact address is an underlined `mailto:` link. The words are copied verbatim from the policy section of `apps/extension/STORE.md`; `tests/privacy-page.test.mjs` fails when the two differ, so edit both together. The public footer links to it with a discreet "Privacy" text link (muted, underlined on hover, `24px` target), the first link of the footer's `nav` labelled "Footer", before "Browser extension" and the "InternCalling — European tech internships" line.

### Company Pages

`/companies` follows `docs/design/companies-mockup.dc.html` and `/companies/[slug]` follows `company-mockup.dc.html`. The directory comes from one request to `GET /api/v1/opportunities/organizations` (`lib/companies.ts`, server-only, through the cached public client with one-hour revalidation): each employer with its roles, countries, cities, latest posting and verified domain, grouped by the API (trim and case ignored). A profile reads only that company's postings with `organization=<name>` (exact match on the API), `100` a page. There is no full-catalog read and no page cap. Slugs come from `lib/company-slug.ts`: lowercase, no diacritics, other characters become `-`. No company description is shown, because the catalog has none. A website domain appears only when it is verified (the posting or the employer registry); it opens in a new tab and says so to screen readers.
- **Directory:**
  - "Companies hiring now" with the real company count;
  - the shared search bar without a country zone (countries are pills here). "Sort by" (Most open roles, Name A–Z, Posted most recently) sits beside it from `1024px` at the bar's height and below it before, and joins the bar's GET form through `form=`;
  - country pills with company counts, using the same pill styles as Explore (`components/explore/filter-controls.tsx`); below `1024px` they scroll sideways inside the gutter;
  - an `aria-live` "N companies" heading;
  - a grid of 4, 3, 2 or 1 columns with the one-time `Reveal`. Each tile is a single link with `liftOnHover`: logo or initials, name, domain, a large open-role count, places and the latest posted label;
  - an empty state with "Clear filters" and an error state as on Explore.
- **Profile:**
  - a "Companies ›" breadcrumb;
  - a flat panel-radius card: logo (`CompanyAvatar size="lg"`), name, domain and cities, plus the figures Open roles, Countries and Latest posting. Below `1024px` the card stacks: logo and name on top, the figures on a wrapping row underneath;
  - "Open roles at …" in compact opportunity tiles with `showCompany={false}`: no logo or company name, only type and posted label;
  - a "Back to all companies" button, full width below `1024px`;
  - a "Do you fit …'s roles?" band on the navigation-track tone, with the button under the text below `1024px`;
  - the official-source note.
- **One address, adapted to the session:** both pages live in the `(companies)` route group. Its layout imports the `(public)` and `(workspace)` layouts and picks one with `getCompanyViewer()` (`lib/company-viewer.ts`, cached per request): a signed-in account with a completed profile gets the AppShell, everyone else (visitors, and accounts that have not finished onboarding) gets the public frame. There is no redirect and no second copy of the pages; `/jobs/companies*` no longer exists.
  - Signed in, the directory is the same `CompanyDirectory` with the same parameters. It adds "Best match for you" as the default sort, and on each card "Best match N%" (or "No match score yet" when the profile has no skills from a CV), then "N open roles", followed by "· N not eligible" only when some roles are `not_eligible`. There is no eligible count: most postings are `review`, `possibly_eligible` or `unknown`, so it read as zero everywhere.
  - These figures come from one paged read of `/api/v1/opportunities/recommended` (`include_ineligible=true`, `100` a page, at most `MAX_RECOMMENDATION_PAGES` in total, for each type that has postings in `/opportunities/counts`; `lib/company-matches.ts`), never one request per company, so expired postings are left out exactly as on Jobs. It stays until the API offers a per-company best-match summary.
  - The signed-in profile uses the same `CompanyHeader` with Open roles, Countries, Latest posting and "Your best match", all from the same recommendations. Its roles render exactly as on Jobs, through `RecommendedJobs`: match score, Save, eligibility, the detail panel that closes on X, Escape or a second click, and the drawer on mobile, best match first. They come from `/recommended` with `organization=<name>`, filtered by the API with no exact matching in the browser; because `/recommended` ranks one opportunity type per request, it is one request for each type the company posts (usually one).
  - In the sidebar and drawer, "Companies" leads to `/companies`; it is active only on `/companies*`, and Jobs only on `/jobs*`.
- **Links into the pages:**
  - "Companies" sits in the public header between Explore and Sign in (`aria-current="page"` on the page itself, `"true"` inside the section);
  - company names link to their page on compact opportunity tiles (raised above the tile's cover link), on Jobs cards and in the job detail view. They always lead to `/companies/<slug>` (`companyHref(name)`), which adapts to the session;
  - in the landing band, only companies that have a page link to it; the hidden copy's links stay out of the tab order, and focus inside the band pauses it.

### Loading States

Every route that waits on the server before it can render has a `loading.tsx`, so a click gives immediate feedback: Jobs, Early careers, Applications, Resumes, Profile, Companies (and one company), Explore (and one posting), and the opportunity detail. The skeleton echoes the page's own layout (`PageSkeleton` in `components/ui/loading-skeleton.tsx`, inside the page's usual column): a title bar and an intro bar, the pill-shaped search bar where the page has one, a row of tab pills where it has list tabs, then a few `SkeletonCard` placeholders, as a list or, for Companies, the directory grid. Bars use `bg-border` at low opacity on the warm-white card surface, with no icons or text. It pulses only through `motion-safe:animate-pulse`; with reduced motion it is static. The wrapper is one `role="status"` region with `aria-busy="true"` and a screen-reader-only "Loading…"; every placeholder is `aria-hidden`. Loading files render static markup only and make no requests.

### Motion and Icons

Use the existing outline SVG icon family for facts and navigation. Shared segmented links use color-only transitions (`150ms`) when motion is allowed; opportunity cards also restrict their transition to colors under the motion-safe condition. No new background animation is part of this system.

**Tailored document names.** A tailored CV downloads as "CV - <Full name> - <Company> - <Job title>.pdf" and a cover letter as "Cover letter - <Full name> - <Company> - <Job title>.pdf". One helper builds them: `documentFileName` in `lib/document-filename.ts`.
- It keeps letters (with diacritics), digits, spaces and `. _ -`; anything else becomes a space and spaces collapse.
- A missing full name, company or title drops its segment. The job title is shortened first, so a name never exceeds 120 characters. With nothing known it is "CV.pdf".
- The full name is the verified account's `full_name`. The company and title come from the posting the document was made for.
- The API stores the same name for saved copies (`documents/filename.py`, tested against the same cases as the web helper).
- The workspace proxy sends the name in `Content-Disposition` for every tailored PDF route, with an ASCII `filename` fallback and the exact UTF-8 name in `filename*` (RFC 5987). The download links use that name, or build it from the job's company and title when the header has none.

**Locations.** A posting's location always reads through one helper, `locationLabel` in `lib/location.ts`: the city and the ISO country with the country name in English ("Almelo, Netherlands", never the raw "Almelo, Overijssel, Nederland"), followed by "Remote" for a remote posting. Without a city and a country, the raw location text is shown. Cards, the job page and the review queue all use it.

**Flags.** A country flag replaces the location pin (it is never added beside it):
- on opportunity cards (landing, Explore, Jobs, a company's page), the job page, company cards and the company header (the company's main country);
- in the country pills on Explore, Companies and the landing page below `1024px`, before the label.

The flag is `16×12px` (`Flag`, `PlaceIcon` in `components/ui/flag.tsx`), with `2px` corners and a thin lavender outline (`ring-1 ring-border`) so white flags stay visible, and it is `aria-hidden` because the country is always written next to it. `PlaceIcon` centres it in the pin's box, so lines keep their alignment. Remote-only postings (remote, no city), postings without a country and countries without a local flag keep the pin. Flags are never shown inside selects or on the map, and never as emoji (Windows does not render flag emoji).

The flags are the 4×3 SVGs from [flag-icons](https://github.com/lipis/flag-icons) (MIT; the licence sits beside them in `apps/web/public/flags/LICENSE`). They are copied only for the countries in the catalog (`FLAG_CODES` in `lib/location.ts`), with no npm dependency. To add a country, copy its `flags/4x3/<code>.svg` and add the code.

**Jobs Country filter.** In Jobs → Filters, the first field is a native "Country" select: "Any country", then the countries with postings by English name A–Z, each with its count from `/opportunities/counts` ("Germany (51)"), read once per page on the Recommended view only. It sends `country=<ISO code>` to `/opportunities/recommended`; there are no images inside the select. The applied-filter chip shows the flag and the English name, and its × removes only the country ("Remove country filter: Germany").

- The counts cover the whole active catalog, all types together, so they can differ slightly from what one type shows.
- An older link or saved search with `location=` still filters: it is read from the URL (trimmed, at most 255 characters) and sent to the API, and searching, applying filters, changing the country, the sort or the list keep it. It shows as a chip, "Location: Berlin", in the same style as the others, counts on the Filters button, and its × ("Remove location Berlin") drops only it; "Clear filters" drops it with the rest. There is no input for it: the Country select is the only way to pick a new place, and a country and a location can be active together. Saving a search while it is active stores the location, as before.
- Saved searches have no country field in the API, so "Save this search" is hidden while a country is applied.

**Jobs eligibility filter.** Roles the student is not eligible for are a filter, not a sort, so they live in Jobs → Filters, not beside "Sort by". Under an "Eligibility" heading the drawer has the checkbox "Include roles I'm not eligible for", with the helper "Shown last when sorted by best match." linked through `aria-describedby`.
- It sets the same `include_ineligible=true` parameter, so existing URLs keep working. Applying filters, searching, removing a chip and "Clear filters" all keep the keyword and the chosen sort.
- When on, it is the chip "Including roles you're not eligible for", removed with ×, and it counts on the Filters button. Both "Clear filters" buttons (chips row and drawer) untick it.
- Under the result count, the ranked order reads "Includes roles you're not eligible for, listed last." With another sort the API mixes them in, so the line reads the sort, then "Includes roles you're not eligible for." without "listed last".

**The Landing Page Motion Exception.** The landing page (`apps/web/src/components/landing/`) is the only place that may animate behind content, and only because the motion carries real data or a labelled example rather than decoration:
- a dotted Europe map in lavender blue with one bubble per country sized by its open postings (`22 + √n × 6` px);
- a pulse ring on the active bubble, and a floating card that follows it, using the panel shadow from the approved mockup;
- an automatic tour of the five largest countries every 3 seconds that stops while a bubble or the card has hover or focus, with a ghost "Pause tour" / "Play tour" button below the map, whose label states the action (no `aria-pressed`), that keeps it paused until resumed (WCAG 2.2.2);
- a one-off entrance rise and count-up of the hero figures;
- a band of companies from the newest catalog page that scrolls sideways (38 s loop) behind a fade mask at its edges, the only permitted gradient; it spans the full width (`full-bleed`), pauses on hover, has a ghost "Pause band" / "Play band" button at the right of its heading row that keeps it still until resumed, and its duplicate copy is hidden from assistive technology;
- a flat, clearly labelled "Example" match preview that checks requirements one at a time, fills its score ring and shows a verdict before moving to the next example, with a ghost "Pause demo" / "Play demo" button and no live region, so steps are not announced. Requirement rows reuse the met and missing match tones;
- a one-time staggered reveal (fade and `0.75rem` rise, `90ms` apart) for the "How InternCalling works" steps and the six "Opportunities to explore" cards when their group first scrolls into view (`Reveal`, `lib/reveal.ts`, IntersectionObserver). Cards are visible by default; they are hidden only after the script marks a group that starts below the viewport, and only when motion is allowed. Without JavaScript or the observer, with reduced motion, or when already on screen, nothing is hidden. The animation does not hold its end state, so the hover lift still applies;
- compact opportunity tiles (`PublicOpportunityCard` with `compact`) under "Opportunities to explore" that lift `4px` and take the primary border on hover, without a shadow, and whose title link covers the whole tile; the "View all N opportunities" pill beside the heading fills with the primary color on hover while its arrow slides `3px`. The "How InternCalling works" steps sit on the navigation-track tone as flat cards with the same hover lift and primary border (the shared `liftOnHover` classes); they stay non-interactive: no link, pointer cursor or focus.

Every animation and transition is applied through `motion-safe:`. With `prefers-reduced-motion: reduce` nothing animates: the tour and the company band stay still, the match preview shows its first example complete, pause buttons are not shown and figures show their final value. Bubbles stay in the brand palette (cobalt blue, electric blue when active) with warm-white numbers. Below `1024px` a compact map (`HeroMap` with `compact`) sits under the hero text and figures, above a list of pills for every country with postings (matching the Countries figure). The compact map:
- is a visualisation, at most `20rem` wide (about `305px` tall) and clipped so nothing scrolls sideways;
- has bubbles that scale with the map width (container units against the `640px` design width), no floating card, and a caption naming the toured country;
- runs the same tour with the same Pause tour button and reduced-motion rules;
- leaves the pills as the controls: a bubble stays a link only if it is a `44×44px` target at the widest compact map, smaller bubbles are hidden from assistive technology, and when none qualifies the whole map is `aria-hidden`. The keyframes live in `globals.css` under the landing page theme block. Do not reuse them elsewhere without extending this exception.

## Do's and Don'ts

### Do:
- Do use semantic color utilities for surfaces, text, actions, borders and focus.
- Do preserve the existing logo and the brand blue, navy and warm-white identity.
- Do keep titles, company names and source facts easy to scan, with long text allowed to wrap.
- Do retain visible focus, semantic controls and reduced-motion behavior.
- Do show missing information honestly and keep profile document sections distinct from editing controls.

### Don't:
- Don't introduce a dark theme or a different brand palette without explicit approval.
- Don't add decorative gradients, heavy shadows or unnecessary animation (the landing page motion is the documented exception).
- Don't use pale or lavender blue as body text on light backgrounds.
- Don't fabricate opportunity facts, match scores or profile content to fill a design.
