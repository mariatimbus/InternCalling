import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(url) {
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  new Function("require", "exports", outputText)((name) => assert.fail("unexpected import " + name), exports);
  return exports;
}
const { documentFileName, contentDisposition, filenameFromDisposition, cleanFilenamePart, MAX_DOCUMENT_FILENAME } = load(new URL("../src/lib/document-filename.ts", import.meta.url));

test("a tailored CV and cover letter are named for the job: CV - name - company - title", () => {
  assert.equal(documentFileName({ fullName: "Ana Pop", company: "Acme Labs", title: "Data Intern" }), "CV - Ana Pop - Acme Labs - Data Intern.pdf");
  assert.equal(documentFileName({ kind: "cover-letter", fullName: "Ana Pop", company: "Acme Labs", title: "Data Intern" }), "Cover letter - Ana Pop - Acme Labs - Data Intern.pdf");
});

test("forbidden characters become spaces and spaces collapse; letters with diacritics, digits and . _ - stay", () => {
  assert.equal(documentFileName({ fullName: "Ana  Pop", company: "Acme/Labs: R&D", title: 'Intern <2027> "C++" | Q?*' }), "CV - Ana Pop - Acme Labs R D - Intern 2027 C Q.pdf");
  assert.equal(documentFileName({ fullName: "Ștefania Țăranu", company: "Zürich Café Ltd.", title: "Data_Eng v2.0 - Ops" }), "CV - Ștefania Țăranu - Zürich Café Ltd - Data_Eng v2.0 - Ops.pdf");
  assert.equal(cleanFilenamePart("a\r\nb\\c\"d\te"), "a b c d e", "no line break, quote or backslash survives");
  assert.equal(cleanFilenamePart("..hidden.."), "hidden", "no leading or trailing dot");
  assert.equal(cleanFilenamePart("Ştiinţă"), "Ştiinţă");
  assert.equal(cleanFilenamePart("Lúcia").normalize("NFC"), "Lúcia", "combining marks are kept, composed");
});

test("the job title is shortened first so the whole name stays within ~120 characters", () => {
  const long = documentFileName({ fullName: "Ana Pop", company: "Acme Labs", title: "Senior ".repeat(40) + "Intern" });
  assert.ok(Array.from(long).length <= MAX_DOCUMENT_FILENAME, long);
  assert.equal(MAX_DOCUMENT_FILENAME, 120);
  assert.ok(long.startsWith("CV - Ana Pop - Acme Labs - Senior Senior"));
  assert.match(long, /[^\s.-]\.pdf$/, "no trailing space, dot or hyphen before .pdf");
  const huge = documentFileName({ fullName: "N".repeat(200), company: "Acme", title: "Intern" });
  assert.ok(Array.from(huge).length <= MAX_DOCUMENT_FILENAME, "a very long name is cut too");
  const accented = documentFileName({ fullName: "Ă".repeat(150) });
  assert.equal(Array.from(accented).length, MAX_DOCUMENT_FILENAME, "counted in characters, not bytes");
});

test("a missing name, company or title drops its segment; with nothing known it is CV.pdf", () => {
  assert.equal(documentFileName({ company: "Acme Labs", title: "Data Intern" }), "CV - Acme Labs - Data Intern.pdf");
  assert.equal(documentFileName({ fullName: "Ana Pop", title: "Data Intern" }), "CV - Ana Pop - Data Intern.pdf");
  assert.equal(documentFileName({ fullName: "Ana Pop", company: "  ", title: null }), "CV - Ana Pop.pdf");
  assert.equal(documentFileName({}), "CV.pdf");
  assert.equal(documentFileName({ fullName: "???", company: "///" }), "CV.pdf");
  assert.equal(documentFileName({ kind: "cover-letter" }), "Cover letter.pdf");
});

test("Content-Disposition carries an ASCII fallback and the exact UTF-8 name in filename* (RFC 5987)", () => {
  assert.equal(contentDisposition("CV - Ana Pop - Acme - Data Intern.pdf"),
    `inline; filename="CV - Ana Pop - Acme - Data Intern.pdf"; filename*=UTF-8''CV%20-%20Ana%20Pop%20-%20Acme%20-%20Data%20Intern.pdf`);
  const header = contentDisposition("CV - Ștefania Țăranu - Zürich Café - Ingénieur.pdf");
  assert.match(header, /^inline; filename="CV - Stefania Taranu - Zurich Cafe - Ingenieur\.pdf"; filename\*=UTF-8''/);
  assert.ok(/^[\x20-\x7e]+$/.test(header), "the whole header is ASCII");
  assert.equal(filenameFromDisposition(header), "CV - Ștefania Țăranu - Zürich Café - Ingénieur.pdf", "filename* round-trips");
  assert.equal(contentDisposition("CV - 日本.pdf", "attachment"), `attachment; filename="CV - __.pdf"; filename*=UTF-8''CV%20-%20%E6%97%A5%E6%9C%AC.pdf`);
  const injected = contentDisposition('CV "x"\r\nSet-Cookie: a=b.pdf');
  assert.doesNotMatch(injected, /[\r\n]|"x"/);
  assert.equal(contentDisposition("O'Brien (2027)*.pdf"), `inline; filename="O Brien 2027.pdf"; filename*=UTF-8''O%20Brien%202027.pdf`, "cleaned before encoding");
});

test("the client reads the name back from the header, filename* first, and ignores anything else", () => {
  assert.equal(filenameFromDisposition(`inline; filename="CV - A.pdf"; filename*=UTF-8''CV%20-%20%C3%81.pdf`), "CV - Á.pdf");
  assert.equal(filenameFromDisposition('inline; filename="cover-letter.pdf"'), "cover-letter.pdf");
  assert.equal(filenameFromDisposition("inline; filename*=UTF-8''%E0%A4%A.pdf"), null, "a broken encoding gives no name");
  assert.equal(filenameFromDisposition(`inline; filename*=UTF-8''..%2F..%2Fetc%2Fpasswd`), "etc passwd.pdf", "no path survives");
  assert.equal(filenameFromDisposition(null), null);
  assert.equal(filenameFromDisposition("inline"), null);
});
