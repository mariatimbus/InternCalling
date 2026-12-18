import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy policy – InternCalling Autofill",
  description: "How the InternCalling Autofill browser extension reads, stores and shares your application details.",
};

const CONTACT = "interncalling.team@gmail.com";

/**
 * The extension's privacy policy, linked from the Chrome Web Store. The wording is copied verbatim from
 * "Privacy policy (draft for the web app's /privacy page)" in apps/extension/STORE.md;
 * tests/privacy-page.test.mjs fails when the two drift apart. Edit both together.
 */
export default function PrivacyPage() {
  return (
    <article className="max-w-[65ch] py-10 sm:py-14">
      <h1 className="page-title">InternCalling Autofill: privacy policy</h1>
      <p className="metadata-text mt-3">Last updated: 16 December 2026</p>
      <div className="reading-text mt-8 space-y-5 sm:text-base">
        <p>
          InternCalling Autofill is a browser extension that fills job application forms with your own details. This
          policy covers the extension only.
        </p>
        <p>
          <strong className="font-semibold text-foreground">What it reads.</strong> When you connect it from your
          signed-in InternCalling account, the extension reads your profile (name, email, phone, location, LinkedIn,
          GitHub, website, university, field of study, graduation year) and your active CV from the InternCalling API.
          You can also type your details in the extension yourself.
        </p>
        <p>
          <strong className="font-semibold text-foreground">Where it keeps it.</strong> Only in your browser, on your
          computer. Your details and CV are stored with Chrome&apos;s extension storage. The sign-in token is kept in
          memory and is gone when the browser closes. Passwords and refresh tokens are never stored.
        </p>
        <p>
          <strong className="font-semibold text-foreground">Who gets it.</strong> The extension&apos;s only network
          requests go to the InternCalling API to read your own profile. When you press &quot;Fill with
          InternCalling&quot; on a Greenhouse, Lever or Ashby application page, the extension puts your details and CV
          into that page&apos;s form. From that moment the application site and its scripts can read them, and the site
          may save or upload them before you submit, under that site&apos;s own privacy policy. Press the button only on
          applications you want to send your details to. The extension never clicks Submit or submits a form itself, has
          no analytics or advertising, and never sells your data or gives it to anyone other than the application page
          you fill.
        </p>
        <p>
          <strong className="font-semibold text-foreground">Deleting it.</strong> &quot;Disconnect&quot; removes the
          token and the details the extension copied from InternCalling. &quot;Delete my details&quot; removes
          everything it saved. Removing the extension from Chrome deletes all of it.
        </p>
        <p>
          <strong className="font-semibold text-foreground">Contact.</strong>{" "}
          <a href={`mailto:${CONTACT}`} className="rounded-sm text-accent underline underline-offset-4 [overflow-wrap:anywhere]">{CONTACT}</a>
        </p>
      </div>
    </article>
  );
}
