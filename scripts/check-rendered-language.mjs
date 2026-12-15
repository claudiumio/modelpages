#!/usr/bin/env node
// Fails when a built file still carries non-English text. The catalog is checked
// by scripts/validate.mjs before the build; this reads what the build actually
// wrote — pages and the JavaScript chunks the directory island runs on — so a
// hard-coded string, or a vendor original that leaked into the client payload,
// is caught too.
// Usage: node scripts/check-rendered-language.mjs [dist]

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = resolve(ROOT, process.argv[2] ?? "dist");
const CJK = /[\p{Script=Han}]/u;

if (!existsSync(DIST)) {
  console.error(`error ${relative(ROOT, DIST)}: no build to check; run pnpm build first`);
  process.exit(1);
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const pages = walk(DIST).filter((file) => /\.(html|js|css)$/.test(file));
const hits = [];
for (const file of pages) {
  const html = readFileSync(file, "utf8");
  const line = html.split("\n").findIndex((text) => CJK.test(text));
  if (line !== -1) hits.push(`${relative(ROOT, file)}:${line + 1}`);
}

for (const hit of hits) console.error(`error ${hit}: built file carries non-English text`);
console.log(
  `${hits.length ? "FAILED" : "OK"} — ${pages.length} built files, ${hits.length} with non-English text`,
);
process.exit(hits.length ? 1 : 0);
