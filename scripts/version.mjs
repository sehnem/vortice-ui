// SPDX-License-Identifier: AGPL-3.0-or-later
// The app has one version, written in five places (webview, Tauri config, Rust crate, engine,
// and the engine's lock file). `check` fails when they disagree, or differ from the release
// tag; `set` writes a new version everywhere.
//
//   node scripts/version.mjs check [version]   e.g. the tag without its "v"
//   node scripts/version.mjs set 0.2.0
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// Each place: a file, and the pattern whose first group is the text before the version.
const places = [
  { file: "package.json", re: /^(\s*"version":\s*")[^"]+/m },
  { file: "src-tauri/tauri.conf.json", re: /^(\s*"version":\s*")[^"]+/m },
  { file: "src-tauri/Cargo.toml", re: /(\[package\][^[]*?\nversion\s*=\s*")[^"]+/ },
  { file: "engine/pyproject.toml", re: /(\[project\][^[]*?\nversion\s*=\s*")[^"]+/ },
  { file: "engine/uv.lock", re: /(\[\[package\]\]\nname = "vortice-ui-engine"\nversion = ")[^"]+/ },
];
// package-lock.json repeats the version twice, and Cargo.lock once for this crate.
const lockfiles = [
  { file: "package-lock.json", re: /^(\s*"name":\s*"vortice-ui",\s*"version":\s*")[^"]+/m },
  { file: "src-tauri/Cargo.lock", re: /(\[\[package\]\]\nname = "vortice-ui"\nversion = ")[^"]+/ },
];

function read(place) {
  const text = readFileSync(join(root, place.file), "utf8");
  const found = place.re.exec(text);
  return { text, version: found ? text.slice(found.index + found[1].length).match(/^[^"]+/)[0] : null };
}

const [command, wanted] = process.argv.slice(2);

if (command === "check") {
  const seen = [...places, ...lockfiles].map((p) => [p.file, read(p).version]);
  const expected = wanted ?? seen[0][1];
  let bad = false;
  if (!SEMVER.test(expected ?? "")) {
    console.error(`"${expected}" is not a version like 1.2.3 or 1.2.3-rc.1`);
    process.exit(1);
  }
  for (const [file, version] of seen) {
    const ok = version === expected;
    if (!ok) bad = true;
    console.log(`${ok ? "ok " : "BAD"} ${file}: ${version ?? "not found"}`);
  }
  if (bad) {
    console.error(`\nEvery file must say ${expected}. Fix with: node scripts/version.mjs set ${expected}`);
    process.exit(1);
  }
} else if (command === "set") {
  if (!SEMVER.test(wanted ?? "")) {
    console.error("usage: node scripts/version.mjs set 1.2.3");
    process.exit(1);
  }
  for (const place of [...places, ...lockfiles]) {
    const { text, version } = read(place);
    if (version === null) {
      console.error(`${place.file}: no version found to replace`);
      process.exit(1);
    }
    writeFileSync(join(root, place.file), text.replace(place.re, `$1${wanted}`));
    console.log(`${place.file}: ${version} -> ${wanted}`);
  }
} else {
  console.error("usage: node scripts/version.mjs check [version] | set <version>");
  process.exit(1);
}
