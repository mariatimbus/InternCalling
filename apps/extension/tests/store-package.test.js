// The Chrome Web Store zip (scripts/store-package.js). Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const store = require("../scripts/store-package.js");
const manifest = require("../manifest.json");

const ROOT = path.resolve(__dirname, "..");

test("the Store manifest is the repository manifest without the key", () => {
  const shipped = store.storeManifest(manifest);
  assert.equal(shipped.key, undefined);
  const { key, ...rest } = manifest;
  assert.ok(key, "the repository manifest keeps its key for Load unpacked");
  assert.deepEqual(shipped, rest);
});

test("the zip holds only what Chrome runs", () => {
  const files = store.storeFiles();
  assert.equal(files[0], "manifest.json");
  for (const file of files.slice(1)) assert.match(file, /^(src\/[\w-]+\.(js|html|css)|icons\/icon-\d+\.png)$/);
  for (const left of ["README.md", "package.json"]) assert.ok(!files.includes(left));
  assert.ok(!files.some((file) => file.startsWith("tests/") || file.startsWith("scripts/")));
});

test("every file the manifest, popup and service worker load is in the zip", () => {
  const files = store.storeFiles();
  const needed = store.referencedFiles();
  assert.ok(needed.includes("src/sync.js") && needed.includes("src/popup.css"));
  assert.deepEqual(needed.filter((file) => !files.includes(file)), []);
});

test("icons are PNG files of the size the manifest names", () => {
  for (const [size, file] of Object.entries({ ...manifest.icons, ...manifest.action.default_icon })) {
    const png = fs.readFileSync(path.join(ROOT, file));
    assert.equal(png.subarray(1, 4).toString(), "PNG", file);
    assert.equal(png.readUInt32BE(16), Number(size), `${file} width`);
    assert.equal(png.readUInt32BE(20), Number(size), `${file} height`);
  }
  assert.ok(manifest.icons["128"], "the Store needs a 128 px icon");
});

test("build writes a zip with exactly these files and no key", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "store-test-"));
  try {
    const zip = store.build(ROOT, out);
    assert.equal(path.basename(zip), `interncalling-autofill-${manifest.version}.zip`);
    const listed = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
    assert.deepEqual(listed.sort(), store.storeFiles().sort());
    const zipped = JSON.parse(execFileSync("unzip", ["-p", zip, "manifest.json"], { encoding: "utf8" }));
    assert.deepEqual(zipped, store.storeManifest(manifest));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("a file the manifest needs but the zip lacks stops the build", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "store-missing-"));
  try {
    fs.cpSync(ROOT, root, { recursive: true, filter: (src) => !src.includes(`${path.sep}dist`) });
    fs.rmSync(path.join(root, "icons", "icon-128.png"));
    assert.throws(() => store.build(root, path.join(root, "dist")), /not in the zip: icons\/icon-128\.png/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
