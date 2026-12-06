import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function load(file) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("require", "exports", outputText)(() => ({}), exports);
  return exports;
}

test("cards say how long ago a posting was published and omit unknown dates", async () => {
  const { postedAgo, opportunitySummary } = await load("../src/lib/opportunities.ts");
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.equal(postedAgo("2026-12-06T08:00:00Z", now), "today");
  assert.equal(postedAgo("2026-12-05T08:00:00Z", now), "yesterday");
  assert.equal(postedAgo("2026-12-01T12:00:00", now), "5 days ago");
  assert.equal(postedAgo("2026-08-01T12:00:00Z", now), "4 months ago");
  assert.equal(postedAgo("2027-01-01T00:00:00Z", now), "today");
  for (const missing of [null, undefined, "", "not a date"]) assert.equal(postedAgo(missing, now), undefined);
  const base = { id: "1", title: "Intern", organization: "Acme", opportunity_type: "internship" };
  assert.equal(opportunitySummary({ ...base, posted_at: null }).postedLabel, "");
  assert.match(opportunitySummary({ ...base, posted_at: new Date().toISOString() }).postedLabel, /^Posted today$/);
});
