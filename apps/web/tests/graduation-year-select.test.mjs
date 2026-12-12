import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    assert.ok(name in dependencies, "unexpected import " + name);
    return dependencies[name];
  }, exports);
  return exports;
}

const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx };
const years = await load("../src/lib/graduation-years.ts");
const { GraduationYearSelect } = await load("../src/components/ui/graduation-year-select.tsx", {
  "react/jsx-runtime": runtime, "@/lib/graduation-years": years, "./select": { Select: "Select" },
});
const options = (tree) => [tree.props.children].flat(Infinity).filter((node) => node?.type === "option").map((node) => [node.props.value, node.props.children]);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => String(from + index));

test("the years run from six years back to eight ahead, ascending", () => {
  assert.deepEqual(years.graduationYearOptions(2026), range(2020, 2034));
  assert.deepEqual(years.graduationYearOptions(2031), range(2025, 2039), "worked out from the year it is given");
  assert.deepEqual(years.graduationYearOptions(2026, "2027"), range(2020, 2034), "a value in range is not listed twice");
  assert.deepEqual(years.graduationYearOptions(2026, " "), range(2020, 2034));
});

test("a saved or CV value outside the range stays as an option, in order", () => {
  assert.deepEqual(years.graduationYearOptions(2026, "2045"), [...range(2020, 2034), "2045"]);
  assert.deepEqual(years.graduationYearOptions(2026, "1998"), ["1998", ...range(2020, 2034)]);
  assert.deepEqual(years.graduationYearOptions(2026, " 2016 "), ["2016", ...range(2020, 2034)], "trimmed");
  assert.deepEqual(years.graduationYearOptions(2026, "2027.5"), ["2027.5", ...range(2020, 2034)], "not a year: kept first, for the existing validation to reject");
});

test("the select starts with an empty Select year option, uses the current year at render and keeps the value and field props", () => {
  const now = new Date().getFullYear();
  const onChange = () => {};
  const tree = GraduationYearSelect({ label: "Graduation year", name: "graduation_year", required: true, value: "", onChange, error: "Pick one" });
  assert.equal(tree.type, "Select");
  assert.deepEqual([tree.props.label, tree.props.name, tree.props.required, tree.props.value, tree.props.onChange, tree.props.error], ["Graduation year", "graduation_year", true, "", onChange, "Pick one"]);
  const listed = options(tree);
  assert.deepEqual(listed[0], ["", "Select year"]);
  assert.deepEqual(listed.slice(1).map(([value]) => value), range(now - 6, now + 8));
  assert.ok(listed.slice(1).every(([value, label]) => value === label));
  const outside = GraduationYearSelect({ label: "Graduation year", value: String(now - 20) });
  assert.equal(outside.props.value, String(now - 20));
  assert.deepEqual(options(outside)[1], [String(now - 20), String(now - 20)], "the out-of-range value is selected, not lost");
});

test("onboarding, quick onboarding and the profile editor all use the select; no number field with arrows from 1900 remains", async () => {
  const source = (file) => readFile(new URL("../src/components/" + file, import.meta.url), "utf8");
  const flow = await source("onboarding/onboarding-flow.tsx");
  const quick = await source("onboarding/quick-onboarding.tsx");
  const editor = await source("profile/profile-editor.tsx");
  for (const [name, text] of [["onboarding-flow", flow], ["quick-onboarding", quick], ["profile-editor", editor]]) {
    assert.match(text, /import \{ GraduationYearSelect \} from "@\/components\/ui\/graduation-year-select";/, name);
    assert.doesNotMatch(text, /"number"|min=\{[^}]*1900|min: 1900|max: 2100/, name + ": no number input for the year");
  }
  assert.match(flow, /current\.key === "graduation_year" \? <GraduationYearSelect key=\{current\.key\} label=\{current\.label\} name=\{current\.key\} required value=\{draft\[current\.key\]\}/, "required, same field name");
  assert.match(quick, /key === "graduation_year"\s*\? <GraduationYearSelect key=\{key\} label=\{label\} value=\{draft\[key\]\} required/, "required; the hidden graduation_year input still carries the value");
  assert.match(quick, /<input type="hidden" name="graduation_year" value=\{draft\.graduation_year\} \/>/);
  assert.match(editor, /key === "graduation_year"\s*\? <GraduationYearSelect label=\{labels\[key\]\} name=\{key\} value=\{draft\[key\]\}/, "optional, as before; same field name");
});
