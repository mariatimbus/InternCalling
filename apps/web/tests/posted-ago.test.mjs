import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => dependencies[name] ?? {}, exports);
  return exports;
}

const DAY = 86_400_000;

test("cards say how long ago a posting was published and omit unknown dates", async () => {
  const { postedLabel, opportunitySummary } = await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) });
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.equal(postedLabel("2026-12-06T08:00:00Z", now), "Posted today");
  assert.equal(postedLabel("2026-12-05T08:00:00Z", now), "Posted yesterday");
  assert.equal(postedLabel("2026-12-01T12:00:00", now), "Posted 5 days ago");
  assert.equal(postedLabel("2026-08-01T12:00:00Z", now), "Posted 4 months ago");
  assert.equal(postedLabel("2027-01-01T00:00:00Z", now), "Posted today");
  for (const missing of [null, undefined, "", "not a date"]) assert.equal(postedLabel(missing, now), undefined);
  const base = { id: "1", title: "Intern", organization: "Acme", opportunity_type: "internship" };
  assert.equal(opportunitySummary({ ...base, posted_at: null }).postedLabel, "");
  assert.match(opportunitySummary({ ...base, posted_at: new Date().toISOString() }).postedLabel, /^Posted today$/);
});

test("postings older than about six months read Hiring all year round", async () => {
  const { postedLabel, hiringAllYearLabel, opportunitySummary, HIRING_ALL_YEAR_AFTER_DAYS } = await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) });
  assert.equal(HIRING_ALL_YEAR_AFTER_DAYS, 183);
  const now = Date.parse("2026-12-06T12:00:00Z");
  const daysAgo = (days) => new Date(now - days * DAY).toISOString();
  assert.equal(postedLabel(daysAgo(182), now), "Posted 6 months ago");
  assert.equal(postedLabel(daysAgo(183), now), "Posted 6 months ago", "the threshold day itself still shows the age");
  assert.equal(postedLabel(daysAgo(184), now), "Hiring all year round");
  assert.equal(postedLabel(daysAgo(28 * 30), now), "Hiring all year round", "never 'Posted 28 months ago'");
  assert.equal(postedLabel(null, now), undefined);
  assert.equal(hiringAllYearLabel(daysAgo(182), now), undefined);
  assert.equal(hiringAllYearLabel(daysAgo(183), now), undefined);
  assert.equal(hiringAllYearLabel(daysAgo(184), now), "Hiring all year round");
  for (const missing of [null, undefined, "", "not a date"]) assert.equal(hiringAllYearLabel(missing, now), undefined);

  const base = { id: "1", title: "Intern", organization: "Acme", opportunity_type: "internship" };
  const old = opportunitySummary({ ...base, posted_at: new Date(Date.now() - 400 * DAY).toISOString() }).postedLabel;
  assert.equal(old, "Hiring all year round", "the summary never prefixes it with 'Posted'");
  assert.equal(opportunitySummary({ ...base, posted_at: null }).postedLabel, "");
});
