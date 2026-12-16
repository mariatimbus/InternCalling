// Builds the zip to upload to the Chrome Web Store. Run: npm run package:store
//
// The zip holds what Chrome runs and nothing else: manifest.json, src/ and icons/.
// Tests, README and package.json stay out. The Store refuses a manifest with "key"
// (it gives the extension its own ID), so the zipped manifest has no "key"; the
// manifest in the repository keeps it for "Load unpacked". See README, "Publishing".
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const SHIPPED = ["src", "icons"];

/** The manifest the Store gets: the repository one without "key". */
function storeManifest(manifest) {
  const { key, ...rest } = manifest;
  return rest;
}

function walk(root, dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(dir, entry.name);
    if (entry.name.startsWith(".")) return [];
    return entry.isDirectory() ? walk(root, name) : [name];
  });
}

/** Every path in the zip, sorted: manifest.json, then src/ and icons/. */
function storeFiles(root = ROOT) {
  return ["manifest.json", ...SHIPPED.flatMap((dir) => walk(root, dir)).sort()];
}

/** Files the manifest, the popup and the service worker load. All must be in the zip. */
function referencedFiles(root = ROOT) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const near = (file, name) => path.posix.join(path.posix.dirname(file), name);
  const popup = manifest.action.default_popup;
  const worker = manifest.background.service_worker;
  const html = fs.readFileSync(path.join(root, popup), "utf8");
  const js = fs.readFileSync(path.join(root, worker), "utf8");
  return [
    worker,
    popup,
    ...manifest.content_scripts.flatMap((script) => script.js),
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action.default_icon || {}),
    ...[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => near(popup, match[1])),
    ...[...js.matchAll(/importScripts\("([^"]+)"\)/g)].map((match) => near(worker, match[1])),
  ];
}

/** Writes dist/interncalling-autofill-<version>.zip and returns its path. */
function build(root = ROOT, outDir = path.join(root, "dist")) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const files = storeFiles(root);
  const missing = referencedFiles(root).filter((file) => !files.includes(file));
  if (missing.length) throw new Error(`not in the zip: ${missing.join(", ")}`);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "interncalling-store-"));
  try {
    for (const file of files.slice(1)) {
      fs.mkdirSync(path.join(stage, path.dirname(file)), { recursive: true });
      fs.copyFileSync(path.join(root, file), path.join(stage, file));
    }
    fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(storeManifest(manifest), null, 2) + "\n");
    fs.mkdirSync(outDir, { recursive: true });
    const zip = path.join(outDir, `interncalling-autofill-${manifest.version}.zip`);
    fs.rmSync(zip, { force: true });
    // -X: no extra file attributes; the list keeps the zip to exactly these files.
    execFileSync("zip", ["-q", "-X", zip, ...files], { cwd: stage });
    return zip;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

module.exports = { storeManifest, storeFiles, referencedFiles, build };

if (require.main === module) console.log(build());
