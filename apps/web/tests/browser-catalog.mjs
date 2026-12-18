/** Read-only verification of the real public catalog, signed out. Requires the dedicated CDP test browser. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const base = process.env.B3_BROWSER_BASE_URL ?? "http://localhost:3000";
const apiOrigin = "http://127.0.0.1:8000";
async function apiJson(route) { const response = await fetch(apiOrigin + route); assert.ok(response.ok, `API ${route} answered ${response.status}`); return response.json(); }
// The whole active catalog, 100 a page (the API maximum), to check every id and figure the pages show.
const first = await apiJson("/api/v1/opportunities?is_active=true&page_size=100&page=1");
assert.ok(first.total > 0, "real opportunities are published");
const catalog = [...first.items];
for (let page = 2; catalog.length < first.total && page <= 100; page++) catalog.push(...(await apiJson(`/api/v1/opportunities?is_active=true&page_size=100&page=${page}`)).items);
const byId = new Map(catalog.map((item) => [item.id, item]));
const counts = await apiJson("/api/v1/opportunities/counts");
/** Same rule as src/lib/company-slug.ts. */
const companySlug = (name) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
const slugs = new Set(catalog.map((item) => companySlug(item.organization)).filter(Boolean));

const targets = await (await fetch((process.env.B3_CDP_ENDPOINT ?? "http://127.0.0.1:9224") + "/json/list")).json();
const ws = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const tasks = new Map();
ws.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id) { const task = tasks.get(message.id); tasks.delete(message.id); if (message.error) task.reject(new Error(JSON.stringify(message.error))); else task.resolve(message.result); } };
function send(method, params = {}) { return new Promise((resolve, reject) => { const current = ++id; tasks.set(current, { resolve, reject }); ws.send(JSON.stringify({ id: current, method, params })); }); }
async function evaluate(expression) { const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error("Browser evaluation failed"); return result.result.value; }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(expression) { for (let i = 0; i < 300; i++) { try { if (await evaluate(`!!(${expression})`)) return; } catch { /* Navigation may replace the execution context. */ } await sleep(50); } throw new Error(`Timed out: ${expression}`); }
async function navigate(route) { await send("Page.navigate", { url: base + route }); await until("document.readyState === 'complete'"); }
async function check(name, expression) { assert.ok(await evaluate(expression), name); console.log(`PASS: ${name}`); }
async function click(expression) { const point = await evaluate(`(() => { const element = (${expression}); if (!element) throw Error('Control missing'); element.scrollIntoView({ block: 'center' }); const r = element.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 }); await sleep(100); }
async function escape() { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(100); }
async function viewport(width, height = 1000) { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 }); }
const directory = process.env.B3_SCREENSHOT_DIR ?? path.join(tmpdir(), "interncalling-live-catalog");
await mkdir(directory, { recursive: true });
async function screenshot(name) { const result = await send("Page.captureScreenshot", { format: "png" }); await writeFile(path.join(directory, `${name}.png`), Buffer.from(result.data, "base64")); }
const visible = "(element) => !!element && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'";
/** Ids of the opportunity cards on the page: each title links to /explore/<id>. */
const cardIds = "[...document.querySelectorAll('main article a[href^=\"/explore/\"]')].map(link => decodeURIComponent(new URL(link.href).pathname.slice('/explore/'.length)))";
const noOverflow = "document.documentElement.scrollWidth === innerWidth";
/** Scrolls until the card for `opportunity` appears in an Explore list that loads more on its own. */
async function findExploreCard(opportunity) {
  await navigate("/explore?q=" + encodeURIComponent(opportunity.title.slice(0, 200))); await until("document.querySelector('main article') || document.body.innerText.includes('No opportunities match')");
  for (let round = 0; round < 15; round++) {
    if ((await evaluate(cardIds)).includes(opportunity.id)) return `[...document.querySelectorAll('main article')].find(card => card.querySelector('a[href="/explore/${encodeURIComponent(opportunity.id)}"]'))`;
    await evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); await sleep(400);
  }
  throw new Error(`Explore did not show ${opportunity.id}`);
}
const isoDate = (value) => value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
const cardDate = (value) => new Date(value).toLocaleDateString("en-GB", { timeZone: "UTC" });

try {
  await send("Page.enable"); await send("Runtime.enable"); await viewport(1440);

  // 1. Landing.
  await navigate("/"); await until("document.querySelectorAll('main article a[href^=\"/explore/\"]').length > 0");
  await check("home contains real opportunities without fictional workspace wording", "!/demo|fictional|example internships|illustrative/i.test(document.body.innerText)");
  const homeIds = await evaluate(cardIds);
  assert.ok(homeIds.length > 0 && homeIds.length <= 6 && homeIds.every((item) => byId.has(item)), "landing cards open /explore/<id> for postings that exist in the API catalog");
  console.log(`PASS: ${homeIds.length} landing cards open /explore/<id> for real catalog ids`);
  await check(`"View all ${first.total} opportunities" shows the real total`, `[...document.querySelectorAll('main a[href="/explore"]')].some(link => link.textContent.replace(/\\s+/g, ' ').trim() === 'View all ${first.total} opportunities')`);
  const bubbles = await evaluate("[...document.querySelectorAll('section[aria-labelledby=hero-heading] > [class*=\"lg:block\"] [role=group] > a')].map(link => ({ code: new URL(link.href).searchParams.get('country'), n: Number(link.textContent.trim()) }))");
  assert.ok(bubbles.length > 0, "the desktop map shows country bubbles");
  for (const { code, n } of bubbles) assert.equal(n, counts.countries[code], `bubble ${code} shows the real count`);
  console.log(`PASS: ${bubbles.length} map bubbles show the real per-country counts`);
  await check("the map tour has a pause button", "[...document.querySelectorAll('button')].some(button => /^(Pause|Play) tour$/.test(button.textContent.trim()))");
  const band = await evaluate("[...document.querySelectorAll('section[aria-labelledby=companies-heading] a')].map(link => new URL(link.href).pathname)");
  assert.ok(band.length > 0 && band.every((route) => /^\/companies\/[a-z0-9-]+$/.test(route) && (slugs.has(route.slice(11)) || slugs.has(route.slice(11).replace(/-\d+$/, "")))), "the company band links to /companies/<slug> of real companies");
  console.log("PASS: the company band links to company pages");
  await check('"How InternCalling works" has 3 steps', "document.querySelectorAll('#how-it-works ol > li').length === 3");
  await screenshot("home-desktop");
  await viewport(390, 844); await navigate("/"); await until("document.querySelector('section[aria-labelledby=hero-heading]')");
  await check("at 390px the compact map is visible and hidden from assistive technology", `(() => { const map = document.querySelector('section[aria-labelledby=hero-heading] .max-w-80'); if (!(${visible})(map)) return false;
    return map.getAttribute('aria-hidden') === 'true' || [...map.querySelectorAll('a')].every(link => link.getBoundingClientRect().width >= 44); })()`);
  await check("at 390px the country pills are links", `(() => { const pills = [...document.querySelectorAll('section[aria-labelledby=hero-heading] ul a')].filter(${visible}); return pills.length > 0 && pills.every(link => new URL(link.href).pathname === '/explore' && new URL(link.href).searchParams.has('country')); })()`);
  await check("the landing page fits 390px without horizontal scrolling", noOverflow);
  await screenshot("home-mobile");
  await viewport(1440);

  // 2. "No deadline stated" on the Explore card and the detail page.
  const undated = catalog.find((item) => !item.deadline);
  const dated = catalog.find((item) => isoDate(item.deadline));
  if (undated) {
    const card = await findExploreCard(undated);
    await check("a posting without a deadline says No deadline stated on its Explore card", `(${card}).innerText.includes('No deadline stated')`);
    await navigate("/explore/" + undated.id); await until("document.querySelector('main h1, main h2')");
    await check("its /explore/<id> page says No deadline stated", "document.querySelector('main').innerText.includes('No deadline stated')");
  } else console.log("SKIP: every published posting states a deadline");
  if (dated) {
    const card = await findExploreCard(dated);
    await check("a posting with a deadline shows the date on its Explore card", `(${card}).innerText.includes(${JSON.stringify(cardDate(dated.deadline))})`);
    await navigate("/explore/" + dated.id); await until("document.querySelector('main h1, main h2')");
    await check("its /explore/<id> page shows the date", `document.querySelector('main').innerText.includes(${JSON.stringify(isoDate(dated.deadline))}) && !document.querySelector('main').innerText.includes('No deadline stated')`);
  } else console.log("SKIP: no published posting states a deadline");

  // 3. Explore.
  await navigate("/explore"); await until("document.querySelector('main article')");
  await check(`Explore shows the real total, ${first.total} opportunities`, `document.querySelector('main h2[aria-live]').textContent.trim() === '${first.total} ${first.total === 1 ? "opportunity" : "opportunities"}'`);
  await check('a "Sort by" select starts on Newest first and offers Deadline soonest and Company A–Z', "(() => { const select = document.querySelector('main select[name=sort]'); return select?.value === 'recent' && document.querySelector('label[for=\"' + select.id + '\"]')?.textContent.trim() === 'Sort by' && [...select.options].map(option => option.textContent).join('|') === 'Newest first|Deadline soonest|Company A–Z'; })()");
  await evaluate("(() => { const select = document.querySelector('main select[name=sort]'); select.value = 'deadline'; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await until("new URLSearchParams(location.search).get('sort') === 'deadline' && document.querySelector('main article')");
  await check("choosing Deadline soonest sends sort=deadline in the URL and keeps the select on it", "document.querySelector('main select[name=sort]').value === 'deadline'");
  await navigate("/explore"); await until("document.querySelector('main article')");
  await check("type and remote pills are links, All is current", "(() => { const pills = [...document.querySelectorAll('nav[aria-label=\"Opportunity type\"]')].find(nav => nav.getClientRects().length).querySelectorAll('a'); return pills.length > 1 && [...pills].every(pill => pill.getAttribute('href').startsWith('/explore')) && [...pills].filter(pill => pill.getAttribute('aria-current') === 'true').map(pill => pill.textContent).join().startsWith('All'); })()");
  const initial = (await evaluate(cardIds)).length;
  if (first.total > initial) {
    await check("no Load more button is shown while scrolling loads results", "![...document.querySelectorAll('button')].some(button => button.textContent.includes('Load more') && button.getClientRects().length)");
    for (let round = 0; round < 20 && (await evaluate(cardIds)).length <= initial; round++) { await evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); await sleep(300); }
    const loaded = await evaluate(cardIds);
    assert.ok(loaded.length > initial, "scrolling to the end loads more cards");
    assert.ok(loaded.every((item) => byId.has(item)) && new Set(loaded).size === loaded.length, "loaded cards are real and unique");
    console.log(`PASS: scrolling loads more results on its own (${initial} → ${loaded.length}), all real catalog ids`);
  } else console.log("SKIP: the catalog fits on the first Explore page, nothing to load on scroll");
  const type = Object.entries(counts.types).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (type) {
    await navigate("/explore?type=" + type); await until("document.querySelector('main article')");
    // The selected pill links back to /explore (it clears itself), so it is told apart from "All" by its label.
    await check(`the ${type} pill is the only current type pill`, "(() => { const nav = [...document.querySelectorAll('nav[aria-label=\"Opportunity type\"]')].find(item => item.getClientRects().length); const current = [...nav.querySelectorAll('a[aria-current=true]')]; return current.length === 1 && !current[0].textContent.startsWith('All'); })()");
    await check("the active type shows a Remove filter tag and Clear all", "[...document.querySelectorAll('ul[aria-label=\"Active filters\"] a')].some(link => (link.getAttribute('aria-label') ?? '').startsWith('Remove filter ')) && [...document.querySelectorAll('ul[aria-label=\"Active filters\"] a')].some(link => link.textContent.trim() === 'Clear all' && link.getAttribute('href') === '/explore')");
  }
  const country = Object.entries(counts.countries).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (country) {
    await navigate("/explore?country=" + country); await until("document.querySelector('main article')");
    await check(`the ${country} filter shows its real count and a Remove filter tag`, `document.querySelector('main h2[aria-live]').textContent.trim().startsWith('${counts.countries[country]} ') && [...document.querySelectorAll('ul[aria-label="Active filters"] a')].some(link => (link.getAttribute('aria-label') ?? '').startsWith('Remove filter '))`);
    await check(`the ${country} pill is current in Popular countries`, "document.querySelectorAll('nav[aria-label=\"Popular countries\"] a[aria-current=true]').length === 1");
  }
  if (counts.remote > 0) {
    await navigate("/explore?remote=1"); await until("document.querySelector('main article')");
    await check("the Remote only pill is current", "[...document.querySelectorAll('nav[aria-label=\"Opportunity type\"] a[aria-current=true]')].some(pill => pill.textContent.includes('Remote only'))");
  }
  await navigate("/explore?q=" + encodeURIComponent("zz-no-such-opportunity-" + Date.now())); await until("document.querySelector('main h2[aria-live]')");
  await check("a search without results shows the empty state", "document.body.innerText.includes('No opportunities match these filters') && !document.querySelector('main article')");
  await navigate("/explore?q=Cloudflare"); await until("document.querySelector('main article') || document.body.innerText.includes('No opportunities match')");
  await check("search filters actual employer data", "[...document.querySelectorAll('main article')].every(card => /cloudflare/i.test(card.innerText))");
  const linked = catalog.find((item) => item.url && companySlug(item.organization));
  if (linked) {
    await navigate("/explore/" + linked.id); await until("document.querySelector('main a[target=_blank]')");
    await check("the detail page links to the official posting from the API", `[...document.querySelectorAll('main a[target=_blank]')].some(link => link.href === new URL(${JSON.stringify(linked.url)}).href && link.rel.includes('noopener'))`);
    await check(`the detail page links to /companies/${companySlug(linked.organization)}`, `!!document.querySelector('main a[href="/companies/${companySlug(linked.organization)}"]')`);
  }
  await viewport(390, 844); await navigate("/explore"); await until("document.querySelector('main article')");
  await click("[...document.querySelectorAll('button[aria-haspopup=dialog]')].find(button => button.textContent.startsWith('Filters'))"); await until("document.querySelector('dialog[open]')");
  await check("at 390px Filters opens the bottom sheet", "document.querySelector('button[aria-haspopup=dialog]').getAttribute('aria-expanded') === 'true' && document.querySelector('dialog[open]').innerText.includes('Country')");
  await screenshot("explore-filters-mobile");
  await escape(); await until("!document.querySelector('dialog[open]')");
  await check("Escape closes the sheet", "document.querySelector('button[aria-haspopup=dialog]').getAttribute('aria-expanded') === 'false'");
  await navigate("/preview/jobs"); await until("location.pathname === '/explore'");
  await check("retired workspace links contain no fictional data", "!/demo|fictional|example internships|illustrative/i.test(document.body.innerText)");
  await viewport(1440);

  // 4. Companies, signed out.
  await navigate("/companies"); await until("document.querySelector('main a[href^=\"/companies/\"]')");
  await check("/companies shows the number of companies, matching its cards", "(() => { const n = Number(document.querySelector('main h1 + p')?.textContent.match(/^(\\d+) compan/)?.[1]); return n > 0 && n === document.querySelectorAll('main a[href^=\"/companies/\"]').length; })()");
  await check('cards show "N open roles" and no match score', "[...document.querySelectorAll('main a[href^=\"/companies/\"]')].every(card => /\\d+\\s*open roles?/.test(card.innerText)) && !/Best match|No match score/.test(document.querySelector('main').innerText)");
  await check('"Companies" is in the top menu with aria-current="page"', "document.querySelector('nav[aria-label=\"Main navigation\"] a[href=\"/companies\"]')?.getAttribute('aria-current') === 'page'");
  const company = await evaluate("(() => { const card = document.querySelector('main a[href^=\"/companies/\"]'); return { href: card.getAttribute('href'), name: card.querySelector('h3').textContent.trim() }; })()");
  await click(`document.querySelector('main a[href="${company.href}"]')`); await until(`location.pathname === '${company.href}' && document.querySelector('main h1')`);
  await check(`a card opens ${company.href} with the company name`, `document.querySelector('main h1').textContent.trim() === ${JSON.stringify(company.name)}`);
  await check("the profile shows Open roles, Countries and Latest posting", "['Open roles', 'Countries', 'Latest posting'].every(label => [...document.querySelectorAll('main dt')].some(term => term.textContent.trim() === label))");
  await check("the profile lists exactly its open roles", "(() => { const term = [...document.querySelectorAll('main dt')].find(item => item.textContent.trim() === 'Open roles'); return Number(term.nextElementSibling.textContent) === document.querySelectorAll('main article').length && document.querySelector('#company-roles').textContent.startsWith('Open roles at'); })()");
  await check('"Companies" stays marked inside the section', "document.querySelector('nav[aria-label=\"Main navigation\"] a[href=\"/companies\"]')?.getAttribute('aria-current') === 'true'");
  await screenshot("company-desktop");
  const missing = await fetch(base + "/companies/zz-no-such-company-" + Date.now());
  assert.equal(missing.status, 404); console.log("PASS: an unknown company slug answers 404");

  // 5. 320px.
  await viewport(320, 812);
  for (const route of ["/", "/explore", "/companies", company.href]) {
    await navigate(route); await until("document.querySelector('main h1')"); await sleep(300);
    await check(`${route} fits a 320px viewport`, noOverflow);
  }
  await screenshot("company-mobile");
  await navigate("/sign-in"); await until("document.querySelector('input[name=email]')");
  await check("Google and LinkedIn are available and Apple is hidden", "['Google','LinkedIn'].every(name => [...document.querySelectorAll('button')].some(button => button.textContent === 'Continue with ' + name)) && ![...document.querySelectorAll('button')].some(button => button.textContent.includes('Apple'))");
  await screenshot("social-mobile");
  console.log(`Read-only live catalog checks passed. Screenshots: ${directory}`);
} finally { ws.close(); }
