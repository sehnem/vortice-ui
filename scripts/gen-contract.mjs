// SPDX-License-Identifier: AGPL-3.0-or-later
// The engine's contract (its pydantic models) as TypeScript: src/contract.ts.
// Run after changing an engine method: npm run gen:contract
// With --check, writes nothing and fails when src/contract.ts is not what it generates.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { compile } from "json-schema-to-typescript";

const env = { ...process.env };
delete env.VIRTUAL_ENV;
const json = execFileSync(
  process.env.VORTICE_UI_PYTHON ?? "uv",
  process.env.VORTICE_UI_PYTHON
    ? ["-m", "vortice_ui_engine.contract"]
    : ["run", "--quiet", "--project", "engine", "python", "-m", "vortice_ui_engine.contract"],
  { encoding: "utf8", env },
);
// Field titles would each become a named type alias; only models keep their names.
function untitle(node, isModel) {
  if (Array.isArray(node)) return node.forEach((n) => untitle(n, false));
  if (!node || typeof node !== "object") return;
  if (!isModel) delete node.title;
  for (const [k, v] of Object.entries(node)) {
    if (k === "$defs") for (const d of Object.values(v)) untitle(d, true);
    else untitle(v, false);
  }
}
const schema = JSON.parse(json);
untitle(schema, true);
const ts = await compile(schema, "Contract", {
  bannerComment:
    "// SPDX-License-Identifier: AGPL-3.0-or-later\n// Generated from the engine's models by scripts/gen-contract.mjs: do not edit.",
  additionalProperties: false,
  ignoreMinAndMaxItems: true,
  style: { semi: true, singleQuote: false, printWidth: 100 },
});
// A model with no fields: no properties at all, rather than `{}` (any non-null value).
const out = ts.replace(/export interface (\w+) \{\}/g, "export type $1 = Record<string, never>;");
if (process.argv.includes("--check")) {
  if (readFileSync("src/contract.ts", "utf8") !== out) {
    console.error("src/contract.ts is stale: run `make contract`");
    process.exit(1);
  }
} else {
  writeFileSync("src/contract.ts", out);
}
