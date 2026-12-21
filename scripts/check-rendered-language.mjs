#!/usr/bin/env bun
// Fails when a file the browser downloads still carries non-English text. The
// catalog is checked by scripts/validate.mjs before the build and the runtime
// snapshot by worker/refresh/validate.ts; this reads the built assets, so a
// hard-coded string in a component, or a vendor original that leaked into the
// island payload, is caught too. The worker bundle itself is skipped on purpose:
// it holds the catalog and the vendor originals, which never leave the server.
// The pages render per request, so their English is proved by the container tests
// in src/lib/*.test.ts.
// Usage: bun scripts/check-rendered-language.mjs [dir]

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = [process.argv[2], ".cloudflare/output/v1/workers/default/assets", "dist"].filter(Boolean);
const DIST = OUTPUT.map((dir) => resolve(ROOT, dir)).find(
  (dir) => existsSync(dir) && readdirSync(dir).length,
);
const CJK = /[\p{Script=Han}]/u;

if (!DIST) {
  console.error(`error ${OUTPUT.join(", ")}: no build to check; run bun run build first`);
  process.exit(1);
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const pages = walk(DIST).filter((file) => /\.(html|mjs|js|css)$/.test(file));
const hits = [];
for (const file of pages) {
  const html = readFileSync(file, "utf8");
  const line = html.split("\n").findIndex((text) => CJK.test(text));
  if (line !== -1) hits.push(`${relative(ROOT, file)}:${line + 1}`);
}

for (const hit of hits) console.error(`error ${hit}: built file carries non-English text`);
console.log(
  `${hits.length ? "FAILED" : "OK"} — ${pages.length} built files in ${relative(ROOT, DIST)}, ` +
    `${hits.length} with non-English text`,
);
process.exit(hits.length ? 1 : 0);
