// The extension asks for as little as it can. A new permission or host must change
// this test on purpose, in a reviewed PR. Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const manifest = require("../manifest.json");
const sync = require("../src/sync.js");

test("permissions: storage, and network access to the InternCalling API only", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.deepEqual(manifest.host_permissions, [`${sync.API_BASE}/*`]);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
});

test("only the InternCalling site can message the extension", () => {
  assert.deepEqual(manifest.externally_connectable, {
    matches: sync.SITE_ORIGINS.map((origin) => `${origin}/*`),
  });
  for (const origin of [...sync.SITE_ORIGINS, sync.API_BASE]) assert.match(origin, /^https:\/\/[^/]+$/);
});

test("content scripts run only on the three application boards", () => {
  const matches = manifest.content_scripts.flatMap((script) => script.matches);
  for (const match of matches) {
    assert.match(match, /^https:\/\/(boards|job-boards(\.eu)?)\.greenhouse\.io\/\*$|^https:\/\/jobs(\.eu)?\.lever\.co\/\*$|^https:\/\/jobs\.ashbyhq\.com\/\*$/);
  }
});

test("the public key is the Chrome Web Store one: Load unpacked gets the Store ID the site sends messages to", () => {
  const der = Buffer.from(manifest.key, "base64");
  const hex = crypto.createHash("sha256").update(der).digest("hex").slice(0, 32);
  const id = [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
  assert.equal(id, "ognpcdbhjbmimanibcchekioicbmblik");
  // A public key only: no private key is ever stored with the extension.
  assert.doesNotThrow(() => crypto.createPublicKey({ key: der, format: "der", type: "spki" }));
});

test("versions match", () => {
  assert.equal(require("../package.json").version, manifest.version);
});
