#!/usr/bin/env bun
// Dependency-free check of the editorial invariants that must hold before we
// publish a plan. Run: bun scripts/validate.mjs [data/catalog.json]

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { build as buildSchemaValidator, OUT as SCHEMA_VALIDATOR } from "./build-schema-validator.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2] ?? "data/catalog.json";
const catalog = JSON.parse(readFileSync(resolve(ROOT, file), "utf8"));

const errors = [];
const warnings = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);
const isUrl = (v) => typeof v === "string" && /^https:\/\//.test(v);
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
// The catalog's own day: what "still ahead" means for a lifecycle date.
const TODAY = String(catalog.generated_at ?? "").slice(0, 10);
// A month-only date is padded to its last day, so "2027-01" compares after "2027-01-05".
const dayOf = (v) => (v?.length === 7 ? `${v}-31` : v);

const schema = JSON.parse(readFileSync(resolve(ROOT, "schema/catalog.schema.json"), "utf8"));

const modelIds = new Set();
for (const m of catalog.models) {
  const where = `model ${m.id}`;
  if (modelIds.has(m.id)) fail(where, "duplicate id");
  modelIds.add(m.id);
  if (!m.id.includes("/")) fail(where, "id must be lab/slug");
  if (!["open", "closed"].includes(m.weights)) fail(where, "weights must be open|closed");
  if (!["llm", "image_model", "video_model", "audio_model"].includes(m.kind)) fail(where, "bad kind");
  if (m.kind === "llm" && !(m.limit?.context > 0)) fail(where, "LLM without context limit");
  if (!m.modalities?.input?.length || !m.modalities?.output?.length) fail(where, "modalities incomplete");
  if (!isUrl(m.specs_source?.url) || !isDate(m.specs_source?.verified_at))
    fail(where, "specs_source incomplete");
  if (m.weights_source !== undefined) {
    const source = m.weights_source;
    if (!isUrl(source.url) || !isDate(source.verified_at) || (source.snippet ?? "").length < 12)
      fail(where, "weights_source needs https url, date and the lab's clause");
  }
  if (m.lifecycle !== undefined) {
    const { status, ends_on, source } = m.lifecycle;
    if (!["deprecated", "retired"].includes(status))
      fail(where, "lifecycle status must be deprecated|retired");
    if (!isUrl(source?.url) || !isDate(source?.verified_at))
      fail(where, "lifecycle needs an https source and date");
    if ((source?.snippet ?? "").length < 12) fail(where, "lifecycle needs the lab's notice in the snippet");
    if (source?.origin !== undefined && !["vendor_notice", "inferred"].includes(source.origin))
      fail(where, "lifecycle origin must be vendor_notice|inferred");
    // A reading is ours, so it owes the note that says so: nothing may put words
    // in the lab's mouth that its page does not print.
    if (source?.origin === "inferred" && !(source.note ?? "").trim())
      fail(where, "lifecycle origin inferred needs the note that explains the reading");
    if (ends_on !== undefined) {
      if (!/^\d{4}-\d{2}(-\d{2})?$/.test(ends_on)) fail(where, "lifecycle ends_on must be a date");
      else if (m.release_date && isDate(m.release_date) && dayOf(ends_on) < m.release_date)
        fail(where, `lifecycle ends_on ${ends_on} is before the release date ${m.release_date}`);
    }
    if (status === "retired" && ends_on !== undefined && dayOf(ends_on) > TODAY)
      fail(where, `lifecycle is retired but ends_on ${ends_on} is still ahead; that is deprecated`);
  }
}

const servedAnywhere = new Set(catalog.plans.flatMap((p) => p.served_model_ids));
for (const m of catalog.models) {
  if (m.weights === "closed" && !servedAnywhere.has(m.id)) {
    fail(`model ${m.id}`, "closed-weight model listed without a plan serving it");
  }
}

const planIds = new Set();
for (const p of catalog.plans) {
  const where = `plan ${p.id}`;
  if (planIds.has(p.id)) fail(where, "duplicate id");
  planIds.add(p.id);
  if (!isUrl(p.official_url)) fail(where, "official_url must be https");
  if (!Array.isArray(p.compatible_clients)) fail(where, "compatible_clients must be an array");
  if (!p.served_model_ids?.length) fail(where, "serves no model");
  for (const id of p.served_model_ids) {
    if (!modelIds.has(id)) warn(where, `serves ${id}, which is outside the catalog`);
  }
  if (p.collection_status === "verified" && !p.tiers.length) fail(where, "verified plan without tiers");
  if (p.collection_status === "verified" && !p.pricing_source)
    fail(where, "verified plan without pricing_source");
  if (p.price_published !== undefined && typeof p.price_published !== "boolean")
    fail(where, `price_published must be a boolean, not ${JSON.stringify(p.price_published)}`);
  if (p.superseded_by !== undefined) {
    if (typeof p.superseded_by !== "string" || !/^[a-z0-9-]+$/.test(p.superseded_by))
      fail(where, "superseded_by must be a plan id");
    else if (p.superseded_by === p.id) fail(where, "superseded_by points at the plan itself");
  }
  // A verified plan either prints prices or says explicitly that it has none.
  if (p.collection_status === "verified") {
    const priced = p.tiers.some((t) => (t.price ?? []).length > 0);
    if (p.price_published === false && priced)
      fail(where, "price_published is false but a tier carries a price");
    if (p.price_published !== false && !priced)
      fail(where, "verified plan with no price must set price_published: false");
  }
  if (p.collection_status === "pending" && !p.tiers.length) {
    // pending plans may not have tiers, that is the point
  }

  for (const t of p.tiers) {
    const tw = `${where} / tier ${t.name}`;
    if (!t.name) fail(tw, "tier without name");
    if (!Array.isArray(t.price)) fail(tw, "price must be an array (empty when unpublished)");
    for (const price of t.price ?? []) {
      if (!(price.amount > 0)) fail(tw, "price amount must be positive");
      if (!/^[A-Z]{3}$/.test(price.currency ?? "")) fail(tw, "currency must be ISO 4217");
      if (!["month", "quarter", "year", "one_time"].includes(price.period)) fail(tw, "bad price period");
      if (!price.as_published) {
        fail(tw, "price needs as_published text");
        continue;
      }
      // The site prints as_published, so it has to carry the recorded amount.
      const printed = Number(
        (String(price.as_published).match(/\d[\d,\s]*(?:\.\d+)?/) ?? [""])[0].replace(/[,\s]/g, ""),
      );
      if (!Number.isFinite(printed) || Math.abs(printed - price.amount) > 0.005) {
        fail(tw, `as_published "${price.as_published}" does not print the amount ${price.amount}`);
      }
    }
    for (const q of t.quotas ?? []) {
      if (!q.limit_raw) fail(tw, "quota without limit_raw");
      if (q.unit !== "unknown" && !/[0-9]/.test(q.limit_raw))
        warn(tw, `quota "${q.limit_raw}" has no number`);
    }
  }

  for (const axis of ["trains_on_data", "zdr"]) {
    const c = p.privacy?.[axis];
    if (!c) {
      fail(where, `privacy.${axis} missing`);
      continue;
    }
    if (!["declared", "ambiguous", "not_declared"].includes(c.status)) fail(where, `bad ${axis} status`);
    if (!isUrl(c.source_url) || !isDate(c.verified_at)) fail(where, `${axis} needs https source and date`);
    if (c.status === "not_declared") {
      if (c.snippet) fail(where, `${axis} is not_declared but carries a snippet`);
      if (c.value) fail(where, `${axis} is not_declared but carries a value`);
    } else if (!c.snippet || c.snippet.length < 12 || !c.value) {
      fail(where, `${axis} is ${c.status} without value and snippet`);
    }
  }

  // An override only narrows a claim the plan already makes for a model it serves:
  // a model the plan does not serve, or one the catalog does not carry, would never
  // be printed, so the exception would hide instead of show.
  for (const override of p.privacy_overrides ?? []) {
    const ow = `${where} / ${override.model_id}`;
    if (!p.served_model_ids.includes(override.model_id))
      fail(ow, "privacy override for a model the plan does not serve");
    if (!catalog.models.some((m) => m.id === override.model_id))
      fail(ow, "privacy override for a model the catalog does not carry");
    for (const axis of ["trains_on_data", "zdr"]) {
      const c = override[axis];
      if (!["declared", "ambiguous"].includes(c?.status))
        fail(ow, `override ${axis} must be declared|ambiguous`);
      if (!isUrl(c?.source_url) || !isDate(c?.verified_at))
        fail(ow, `override ${axis} needs https source and date`);
      if (!c?.snippet || c.snippet.length < 12 || !c?.value)
        fail(ow, `override ${axis} needs a value and a verbatim snippet`);
    }
  }
}

for (const p of catalog.plans) {
  if (!p.superseded_by) continue;
  const where = `plan ${p.id}`;
  const target = catalog.plans.find((x) => x.id === p.superseded_by);
  if (!target) {
    fail(where, `superseded_by points at ${p.superseded_by}, which is not a tracked plan`);
    continue;
  }
  if (target.collection_status !== "verified")
    fail(where, `superseded_by points at ${target.id}, which is itself ${target.collection_status}`);
}

// The name overrides are editorial, so their provenance is what the gate checks:
// each entry names the lab's page and the day it was read, and the catalog prints it.
const namesRegistry = JSON.parse(readFileSync(resolve(ROOT, "registry/names.json"), "utf8"));
for (const entry of namesRegistry.models ?? []) {
  const where = `registry/names.json ${entry.id}`;
  if (!modelIds.has(entry.id)) fail(where, "corrects a model the catalog does not carry");
  if (!entry.name) fail(where, "override without a name");
  if (!isUrl(entry.source_url) || !isDate(entry.verified_at))
    fail(where, "needs an https source_url and verified_at");
  const model = catalog.models.find((m) => m.id === entry.id);
  if (model && model.name !== entry.name) fail(where, `the catalog prints "${model.name}"`);
}

// registry/specs.json is editorial too: each correction names the lab's page and the
// day it was read, and the catalog prints the value it carries. A correction carries a
// window, modalities, capability flags, or any of them; the flags and modalities are
// checked against the same contract the catalog schema enforces, so an invented key or
// a string value fails here instead of only in the Worker at refresh time.
const capabilitiesSchema = schema.$defs.model.properties.capabilities;
const specsRegistry = JSON.parse(readFileSync(resolve(ROOT, "registry/specs.json"), "utf8"));
for (const entry of specsRegistry.models ?? []) {
  const where = `registry/specs.json ${entry.id}`;
  if (!modelIds.has(entry.id)) fail(where, "corrects a model the catalog does not carry");
  if (entry.limit === undefined && entry.modalities === undefined && entry.capabilities === undefined)
    fail(where, "needs a window, modalities or a capability to correct");
  if (entry.limit !== undefined) {
    if (!Number.isInteger(entry.limit.context) || entry.limit.context <= 0)
      fail(where, "needs a context window");
    if (
      entry.limit.output !== undefined &&
      (!Number.isInteger(entry.limit.output) || entry.limit.output <= 0)
    )
      fail(where, "output limit must be a positive integer");
  }
  const inputModalities = ["text", "image", "audio", "video", "pdf"];
  const outputModalities = ["text", "image", "audio", "video"];
  if (entry.modalities !== undefined) {
    const { input, output } = entry.modalities;
    if (!Array.isArray(input) || !input.length || !input.every((m) => inputModalities.includes(m)))
      fail(where, "modalities.input must list text|image|audio|video|pdf");
    if (!Array.isArray(output) || !output.length || !output.every((m) => outputModalities.includes(m)))
      fail(where, "modalities.output must list text|image|audio|video");
  }
  if (entry.capabilities !== undefined) {
    if (
      typeof entry.capabilities !== "object" ||
      entry.capabilities === null ||
      Array.isArray(entry.capabilities)
    )
      fail(where, "capabilities must be an object");
    else
      for (const [key, value] of Object.entries(entry.capabilities)) {
        if (!Object.hasOwn(capabilitiesSchema.properties, key))
          fail(where, `capabilities.${key} is not a flag the catalog carries`);
        else if (typeof value !== "boolean") fail(where, `capabilities.${key} must be a boolean`);
      }
  }
  if (!isUrl(entry.source_url) || !isDate(entry.verified_at))
    fail(where, "needs an https source_url and verified_at");
  if ((entry.snippet ?? "").trim().length < 12) fail(where, "needs the lab's clause in the snippet");
  const model = catalog.models.find((m) => m.id === entry.id);
  if (model && entry.limit !== undefined && model.limit?.context !== entry.limit.context)
    fail(where, `the catalog prints ${model.limit?.context} tokens`);
  if (model && entry.modalities !== undefined) {
    if (
      JSON.stringify(model.modalities?.input) !== JSON.stringify(entry.modalities.input) ||
      JSON.stringify(model.modalities?.output) !== JSON.stringify(entry.modalities.output)
    )
      fail(where, `the catalog prints modalities ${JSON.stringify(model.modalities)}`);
  }
  if (model && entry.capabilities !== undefined) {
    for (const [key, value] of Object.entries(entry.capabilities))
      if (model.capabilities?.[key] !== value)
        fail(where, `the catalog prints capabilities.${key} ${model.capabilities?.[key]}`);
  }
}

// registry/lifecycle.json carries the lab's notice, so the gate checks the notice
// itself and that the catalog prints it: a status the site shows with no source, or
// a catalog entry the registry does not back, is a fact nobody can check.
const lifecycleRegistry = JSON.parse(readFileSync(resolve(ROOT, "registry/lifecycle.json"), "utf8"));
const lifecycleById = new Map();
for (const entry of lifecycleRegistry.models ?? []) {
  const where = `registry/lifecycle.json ${entry.id}`;
  if (lifecycleById.has(entry.id)) fail(where, "duplicate id");
  lifecycleById.set(entry.id, entry);
  const model = catalog.models.find((m) => m.id === entry.id);
  if (!model) {
    fail(where, "marks a model the catalog does not carry");
    continue;
  }
  if (!["deprecated", "retired"].includes(entry.status)) fail(where, "status must be deprecated|retired");
  if (!isUrl(entry.source_url)) fail(where, "needs an https source_url");
  if ((entry.snippet ?? "").trim().length < 12) fail(where, "needs the lab's notice in the snippet");
  if (!isDate(entry.verified_at)) fail(where, "needs a verified_at date");
  const ORIGIN = ["vendor_notice", "inferred"];
  if (entry.origin !== undefined && !ORIGIN.includes(entry.origin))
    fail(where, "origin must be vendor_notice|inferred");
  // A reading is ours, so it owes the note that says so: nothing may put words in
  // the lab's mouth that its page does not print.
  if (entry.origin === "inferred" && !(entry.note ?? "").trim())
    fail(where, "origin inferred needs the note that explains the reading");
  if (entry.snippet_original !== undefined) {
    if (!entry.snippet_original.trim()) fail(where, "keeps an empty snippet_original");
    if (!/\p{Script=Han}/u.test(entry.snippet_original))
      fail(where, "snippet_original is not the lab's own non-English string");
  }
  if (entry.ends_on !== undefined) {
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(entry.ends_on)) fail(where, "ends_on must be a date");
    else if (model.release_date && dayOf(entry.ends_on) < model.release_date)
      fail(where, `ends_on ${entry.ends_on} is before the release date ${model.release_date}`);
    if (entry.status === "retired" && dayOf(entry.ends_on) > TODAY)
      fail(where, `retired with ends_on ${entry.ends_on} still ahead; that is deprecated`);
  }
  const printed = model.lifecycle;
  if (!printed) fail(where, "the catalog carries no lifecycle for it; run the extractor");
  else {
    if (printed.status !== entry.status) fail(where, `the catalog prints "${printed.status}"`);
    if ((printed.ends_on ?? null) !== (entry.ends_on ?? null))
      fail(where, `the catalog prints ends_on ${printed.ends_on ?? "none"}`);
    if (printed.source?.snippet !== entry.snippet) fail(where, "the catalog prints another snippet");
    if ((printed.source?.origin ?? "vendor_notice") !== (entry.origin ?? "vendor_notice"))
      fail(where, `the catalog prints origin ${printed.source?.origin ?? "vendor_notice"}`);
  }
}
for (const model of catalog.models) {
  if (model.lifecycle && !lifecycleById.has(model.id))
    fail(`model ${model.id}`, "carries a lifecycle that registry/lifecycle.json does not back");
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateCatalog = ajv.compile(schema);
if (!validateCatalog(catalog)) {
  for (const err of validateCatalog.errors ?? []) {
    fail(
      `schema ${err.instancePath || "/"}`,
      `${err.message ?? "invalid"}${
        err.params?.additionalProperty ? ` (${err.params.additionalProperty})` : ""
      }`,
    );
  }
}

const baseline = JSON.parse(readFileSync(resolve(ROOT, "data/join-baseline.json"), "utf8"));
const pinned = new Set(baseline.unresolved);
const unresolved = new Set();
for (const p of catalog.plans) {
  for (const id of p.served_model_ids) {
    if (!modelIds.has(id)) unresolved.add(`${p.id}|${id}`);
  }
}
for (const key of unresolved) {
  if (!pinned.has(key))
    fail(`join ${key}`, "plan link resolves to no model and is not in data/join-baseline.json");
}
for (const key of pinned) {
  if (!unresolved.has(key))
    fail(`join ${key}`, "pinned broken link is gone; drop it from data/join-baseline.json");
}

// A plan read on a Chinese page must keep the vendor's own string for everything
// the site prints, so a translation can be checked against the page it came from.
const printedNumbers = (text) =>
  [...String(text).matchAll(/\d[\d,]*(?:\.\d+)?/g)]
    .map((m) => Number(m[0].replace(/,/g, "")))
    .sort((a, b) => a - b);
for (const p of catalog.plans) {
  if (p.source_language !== "zh") continue;
  const where = `plan ${p.id}`;
  const hasText = (value) => value !== undefined && value !== null && `${value}`.trim() !== "";
  const need = (value, label) => {
    if (!hasText(value)) fail(where, `${label} is missing the vendor's own string (source_language: zh)`);
  };
  need(p.privacy.policy_operator_original, "privacy.policy_operator_original");
  if (p.plan_restrictions.length) {
    need(p.plan_restrictions_original?.length, "plan_restrictions_original");
    if (p.plan_restrictions_original && p.plan_restrictions_original.length !== p.plan_restrictions.length)
      fail(where, "plan_restrictions_original does not have one entry per translated term");
  }
  for (const axis of ["trains_on_data", "zdr"]) {
    const claim = p.privacy[axis];
    if (claim.status !== "not_declared") need(claim.snippet_original, `${axis}.snippet_original`);
  }
  for (const t of p.tiers) {
    need(t.name_original, `tier "${t.name}" name_original`);
    for (const price of t.price) {
      need(price.as_published_original, `price "${price.as_published}" as_published_original`);
      if (!hasText(price.as_published_original)) continue;
      // The translation and the vendor's string must print the same figures: a
      // filled-in or edited original is a made-up source, not provenance.
      const printed = printedNumbers(price.as_published).join();
      const original = printedNumbers(price.as_published_original).join();
      if (printed !== original)
        fail(
          `plan ${p.id} / tier ${t.name}`,
          `as_published_original "${price.as_published_original}" prints ${original || "no number"}, ` +
            `while as_published "${price.as_published}" prints ${printed || "no number"}`,
        );
    }
    for (const q of t.quotas) {
      need(q.limit_raw_original, `quota "${q.limit_raw}" limit_raw_original`);
      if (q.note) need(q.note_original, `quota "${q.limit_raw}" note_original`);
    }
  }
}

// A plan that silently loses or gains a served model is a data change, not rounding.
const servedPinned = baseline.served ?? {};
for (const p of catalog.plans) {
  const pinnedList = servedPinned[p.id];
  const actual = [...p.served_model_ids].sort();
  if (!pinnedList) {
    if (actual.some((id) => !modelIds.has(id))) {
      fail(
        `join ${p.id}`,
        "new plan with unresolved links; pin its served models in data/join-baseline.json",
      );
    }
    continue;
  }
  const missing = pinnedList.filter((id) => !actual.includes(id));
  const added = actual.filter((id) => !pinnedList.includes(id));
  if (missing.length)
    fail(`join ${p.id}`, `no longer serves ${missing.join(", ")}; re-read the vendor or update the baseline`);
  if (added.length) fail(`join ${p.id}`, `now serves ${added.join(", ")}; update data/join-baseline.json`);
}
for (const id of Object.keys(servedPinned)) {
  if (!planIds.has(id))
    fail(`join ${id}`, "plan is gone from the catalog; drop it from data/join-baseline.json");
}

// The site is English: no string it prints may carry CJK characters. A vendor
// page that is not in English is translated, and the source text goes into the
// matching *_original field, which nothing renders.
const CJK = /[\p{Script=Han}]/u;
const isOriginal = (key) => key.endsWith("_original");
const scanPrinted = (value, where) => {
  if (typeof value === "string") {
    if (CJK.test(value))
      fail(where, "prints non-English text; translate it and keep the source in a *_original field");
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      scanPrinted(item, `${where}[${i}]`);
    });
    return;
  }
  if (value && typeof value === "object")
    for (const [key, inner] of Object.entries(value))
      if (!isOriginal(key)) scanPrinted(inner, `${where}.${key}`);
};
scanPrinted(catalog, "catalog");

// An *_original field is provenance for the English string beside it, so the
// pair has to exist together, and lists keep one entry per translated entry.
const empty = (v) => v === undefined || (typeof v === "string" && v.trim() === "");
const scanOriginals = (value, where) => {
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      scanOriginals(item, `${where}[${i}]`);
    });
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, original] of Object.entries(value)) {
    const at = `${where}.${key}`;
    if (isOriginal(key)) {
      const english = value[key.slice(0, -"_original".length)];
      if (empty(english)) fail(at, "keeps a vendor original without the English string it belongs to");
      if (Array.isArray(original) && original.length !== (english ?? []).length) {
        fail(at, `has ${original.length} entries but the English list has ${english.length}`);
      }
      continue;
    }
    scanOriginals(original, at);
  }
};
scanOriginals(catalog, "catalog");

const forbidden = JSON.stringify(catalog).match(
  /effective_cost|cost_per_token|converted_usd|normalized_price/g,
);
if (forbidden) fail("catalog", `contains a derived-cost field: ${forbidden[0]}`);

// The Worker validates against a generated copy of the schema; a stale copy would
// let the runtime accept what CI refuses.
if (readFileSync(SCHEMA_VALIDATOR, "utf8") !== buildSchemaValidator()) {
  fail("schema validator", "worker/refresh/catalog-schema.generated.ts is stale; run `bun run build:schema`");
}

for (const line of warnings) console.warn(`warn  ${line}`);
for (const line of errors) console.error(`error ${line}`);
console.log(
  `${errors.length ? "FAILED" : "OK"} — ${catalog.models.length} models, ${catalog.plans.length} plans, ` +
    `${catalog.plans.filter((p) => p.collection_status === "verified").length} verified, ${warnings.length} warnings`,
);
process.exit(errors.length ? 1 : 0);
