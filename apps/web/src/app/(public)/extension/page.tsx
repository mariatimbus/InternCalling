import Link from "next/link";
import { AUTOFILL_HOSTS, EXTENSION_STORE_URL } from "@/lib/extension";

export const metadata = { title: "Autofill extension | InternCalling" };

const link = "font-medium text-accent underline underline-offset-2 hover:text-accent-hover";

/** Install steps for students, from apps/extension/README.md. Linked from the job panel when the extension is missing. */
export default function ExtensionPage() {
  return <article className="max-w-2xl space-y-8 py-8 sm:py-12">
    <header className="space-y-3">
      <h1 className="page-title">Fill applications faster with InternCalling Autofill</h1>
      <p className="reading-text">
        A Chrome extension that types your name, email, phone, links and studies from your InternCalling profile into
        application forms on Greenhouse, Lever and Ashby, and attaches the CV from your profile. You check the form and
        press Submit yourself.
      </p>
    </header>

    <section className="space-y-3">
      <h2 className="section-title">Install it</h2>
      <ol className="reading-text list-decimal space-y-2 pl-5">
        <li>Use Google Chrome on a computer. The extension does not work in Safari, Firefox or on phones.</li>
        <li>
          Open <a href={EXTENSION_STORE_URL} target="_blank" rel="noopener noreferrer" className={link}>InternCalling Autofill
          in the Chrome Web Store<span className="sr-only"> (opens in a new tab)</span></a> and click <strong>Add to Chrome</strong>.
        </li>
        <li>Optional: click the puzzle icon next to the address bar and pin InternCalling Autofill, so its icon is always in reach.</li>
        <li>Come back to InternCalling and reload the page.</li>
      </ol>
    </section>

    <section className="space-y-3">
      <h2 className="section-title">Use it</h2>
      <ol className="reading-text list-decimal space-y-2 pl-5">
        <li>Sign in and open an internship from <Link href="/jobs" className={link}>your jobs</Link> that is posted on Greenhouse, Lever or Ashby.</li>
        <li>Click <strong>Autofill with the InternCalling extension</strong>. The application opens in a new tab and the extension gets your details.</li>
        <li>On the application page, click <strong>Fill with InternCalling</strong> (bottom left). On Ashby, open the Application tab first.</li>
        <li>Check every field outlined in blue and the attached CV, answer the remaining questions yourself, then submit.</li>
      </ol>
    </section>

    <section className="space-y-3">
      <h2 className="section-title">What it never does</h2>
      <ul className="reading-text list-disc space-y-2 pl-5">
        <li>Submit a form, tick a box, or answer questions about salary, visa, gender or similar.</li>
        <li>Overwrite something you already typed.</li>
        <li>Keep your password. Your details stay in this browser; &ldquo;Disconnect&rdquo; or &ldquo;Delete my details&rdquo; in the extension removes them.</li>
      </ul>
      <p className="metadata-text">
        Once a form is filled, the application site can read your details and CV, as if you had typed them, so fill only
        applications you mean to send. Supported sites: {AUTOFILL_HOSTS.join(", ")}.
      </p>
    </section>
  </article>;
}
