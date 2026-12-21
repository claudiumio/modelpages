#!/usr/bin/env bun

// Generates the standalone schema validator the Worker runs. Ajv compiles a schema
// with `new Function`, which the Workers runtime refuses, so the validator is
// generated here and imported as plain JavaScript. Run it with `bun run build:schema`
// after editing schema/catalog.schema.json; `bun run validate` fails when the
// generated file does not match the schema.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";
import addFormats from "ajv-formats";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SCHEMA = resolve(ROOT, "schema/catalog.schema.json");
export const OUT = resolve(ROOT, "worker/refresh/catalog-schema.generated.ts");

const header = (source) =>
  `// Generated from schema/catalog.schema.json (sha256 ${createHash("sha256").update(source).digest("hex").slice(0, 16)}) by scripts/build-schema-validator.mjs.\n// Do not edit; run \`bun run build:schema\` and commit the result.\n`;

export function build() {
  const source = readFileSync(SCHEMA, "utf8");
  const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
  addFormats(ajv);
  // The generated code pulls the format and length helpers with `require`, which
  // the Workers runtime does not have; import them instead.
  const body = standaloneCode(ajv, ajv.compile(JSON.parse(source)))
    .replaceAll('require("ajv-formats/dist/formats")', "ajvFormats")
    .replaceAll('require("ajv/dist/runtime/ucs2length").default', "ajvUcs2Length");
  return (
    "// @ts-nocheck -- generated code, checked by the schema itself.\n" +
    'import ajvFormats from "ajv-formats/dist/formats";\n' +
    'import ajvUcs2LengthModule from "ajv/dist/runtime/ucs2length";\n' +
    "const ajvUcs2Length = ajvUcs2LengthModule.default ?? ajvUcs2LengthModule;\n" +
    header(source) +
    body
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, build());
  console.log(`wrote ${OUT.slice(ROOT.length + 1)}`);
}
