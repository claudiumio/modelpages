#!/usr/bin/env bun

// Builds data/catalog.json from a models.dev dump + registry/plans.json + curated/*.json.
// Usage: bun scripts/extract.mjs [--raw raw/models.dev.api.json] [--out data/catalog.json]
//                                  [--keep-models data/catalog.json] [--verified-at YYYY-MM-DD]
// --keep-models reuses the models and sources of an existing catalog and rebuilds
// only the plans, so an edit to curated/ does not pull unrelated model drift.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
};

const RAW = resolve(ROOT, arg("--raw", "raw/models.dev.api.json"));
const OUT = resolve(ROOT, arg("--out", "data/catalog.json"));
const KEEP_MODELS = arg("--keep-models", null);
// The day the vendor pages and the dump were read: the run's own date, the same
// clock the Worker uses, so a regenerated catalog never claims an older reading.
const VERIFIED_AT = arg("--verified-at", new Date().toISOString().slice(0, 10));

const LAB_NAMES = {
  deepseek: "DeepSeek",
  zhipuai: "Zhipu AI",
  moonshotai: "Moonshot AI",
  minimax: "MiniMax",
  alibaba: "Alibaba",
  "bytedance-seed": "ByteDance Seed",
  tencent: "Tencent",
  xiaomi: "Xiaomi",
  stepfun: "StepFun",
  meituan: "Meituan",
  huawei: "Huawei",
  bailing: "Ant Ling",
  sensenova: "SenseTime",
  baidu: "Baidu",
  // Open-weight labs outside the big-Chinese set: smaller shops whose weights
  // are published on the lab's own Hugging Face org.
  deepreinforce: "Ornith AI",
  thinkingmachines: "Thinking Machines Lab",
  reflection: "Reflection AI",
  inclusionai: "InclusionAI",
  poolside: "Poolside",
  openbmb: "OpenBMB",
  "swiss-ai": "Swiss AI",
  ibm: "IBM",
  liquid: "Liquid AI",
  "arcee-ai": "Arcee AI",
  rekaai: "Reka AI",
  baichuan: "Baichuan",
  sarvam: "Sarvam AI",
  aisingapore: "AI Singapore",
  mindlab: "MindLab",
  "nex-agi": "Nex AGI",
  recursive: "Recursive Superintelligence",
  ricursiveai: "Ricursive Intelligence",
};

// A lab we admit by exact canonical id when its wider family or sibling tiers stay
// out of the catalog.
const MODEL_LABS = {
  "generalreasoning/relic-y2k-20b-chat": "General Reasoning",
  "mistral/mistral-5-flash": "Mistral AI",
  "mistral/mistral-5-nano": "Mistral AI",
  "nvidia/nemotron-labs-cascade-3-30b-a3b": "NVIDIA",
  "prime-intellect/intellect-4": "Prime Intellect",
};
// A record models.dev carries without a canonical id is admitted only when its raw
// id is listed here, so the dump's reseller records keep their own scope.
const RAW_MODEL_LABS = {
  "generalreasoning/relic-y2k-20b-chat": "General Reasoning",
  "perplexity/hydra-1-flash": "Perplexity",
  "nvidia/nemotron-labs-cascade-3-30b-a3b": "NVIDIA",
};

if (!existsSync(RAW)) {
  console.error(`raw dump missing, fetching https://models.dev/api.json -> ${RAW}`);
  writeFileSync(RAW, Buffer.from(await (await fetch("https://models.dev/api.json")).arrayBuffer()));
}
const raw = readFileSync(RAW);
const dump = JSON.parse(raw.toString());
// Every id the dump carries, before the lab allow-list drops any of them: an
// editorial record retires against what models.dev published, not against what
// this catalog chose to ingest.
const dumpIds = new Set();
for (const provider of Object.values(dump))
  for (const m of Object.values(provider.models ?? {})) {
    if (m.canonical_model_id) dumpIds.add(m.canonical_model_id);
    if (m.id?.includes("/")) dumpIds.add(m.id);
  }
const registry = JSON.parse(readFileSync(resolve(ROOT, "registry/plans.json"), "utf8"));
const kept = KEEP_MODELS ? JSON.parse(readFileSync(resolve(ROOT, KEEP_MODELS), "utf8")) : null;

// models.dev lags a lab's own page: a correction there overrides its open_weights
// flag and keeps the lab's clause beside the badge.
const weightOverrides = new Map(
  JSON.parse(readFileSync(resolve(ROOT, "registry/weights.json"), "utf8")).models.map((w) => [w.id, w]),
);
const applyWeights = (model) => {
  const patch = weightOverrides.get(model.id);
  if (!patch) return model;
  return {
    ...model,
    weights: patch.weights,
    weights_source: {
      url: patch.source_url,
      snippet: patch.snippet,
      verified_at: patch.verified_at,
      ...(patch.note ? { note: patch.note } : {}),
    },
  };
};

// A lab that publishes a context window the dump does not carry keeps that figure
// and its page: the specs override replaces the record's numbers and the source link.
const specsOverrides = new Map(
  JSON.parse(readFileSync(resolve(ROOT, "registry/specs.json"), "utf8")).models.map((s) => [s.id, s]),
);
const applySpecs = (model) => {
  const patch = specsOverrides.get(model.id);
  if (!patch) return model;
  return {
    ...model,
    ...(patch.limit ? { limit: patch.limit } : {}),
    ...(patch.modalities ? { modalities: patch.modalities } : {}),
    ...(patch.capabilities ? { capabilities: { ...model.capabilities, ...patch.capabilities } } : {}),
    specs_source: {
      url: patch.source_url,
      verified_at: patch.verified_at,
      ...(patch.snippet ? { snippet: patch.snippet } : {}),
      ...(patch.note ? { note: patch.note } : {}),
    },
  };
};

// A lab that publishes a model models.dev does not carry yet keeps its whole record
// here; the dump wins the day it carries the same id, so the entry retires itself.
const injected = JSON.parse(readFileSync(resolve(ROOT, "registry/models.json"), "utf8")).models;

// models.dev collapses a lab's retired ids onto the live canonical and the picker
// keeps the name of whichever one it read first; a name correction read off the
// lab's page overrides it.
const nameOverrides = new Map(
  JSON.parse(readFileSync(resolve(ROOT, "registry/names.json"), "utf8")).models.map((n) => [n.id, n]),
);
const applyName = (model) => {
  const patch = nameOverrides.get(model.id);
  return patch ? { ...model, name: patch.name } : model;
};

// A lab that published the end of a model keeps the notice beside the badge, and
// the directory reads the status from the model, never from models.dev's provider flag.
const lifecycleOverrides = new Map(
  JSON.parse(readFileSync(resolve(ROOT, "registry/lifecycle.json"), "utf8")).models.map((l) => [l.id, l]),
);
const applyLifecycle = (model) => {
  const patch = lifecycleOverrides.get(model.id);
  if (!patch) return model;
  return {
    ...model,
    lifecycle: {
      status: patch.status,
      ...(patch.ends_on ? { ends_on: patch.ends_on } : {}),
      source: {
        ...(patch.origin ? { origin: patch.origin } : {}),
        url: patch.source_url,
        snippet: patch.snippet,
        ...(patch.snippet_original ? { snippet_original: patch.snippet_original } : {}),
        verified_at: patch.verified_at,
        ...(patch.note ? { note: patch.note } : {}),
      },
    },
  };
};
const applyEdits = (model) => applyName(applyWeights(applySpecs(applyLifecycle(model))));

const curated = new Map();
for (const file of readdirSync(resolve(ROOT, "curated"))) {
  if (!file.endsWith(".json")) continue;
  const doc = JSON.parse(readFileSync(resolve(ROOT, "curated", file), "utf8"));
  curated.set(doc.plan_id, doc);
}

// A record names the model, or it is one provider's own name for its service:
// "Qwen3 32B (SCX.ai (Turbo))", "Qwen/Qwen3-8B" and "MiMo V2 Flash Free" are a
// reseller, a repository path and a tier label. Those still count for weights and
// availability, but a record that names the model outranks them for the name and
// the limits the catalog prints.
const namesTheModel = (name) => Boolean(name) && !/[()/:]/.test(name) && !/\bfree\b/i.test(name);
// A record that repeats an id back as its name ("deepseek-v4-pro", "Hy4 preview",
// "kimi-k2-0905-preview") says nothing about the model: it still counts for the
// limits, never for the name.
const echoesId = (name, id, recordId) => {
  if (name === recordId) return true;
  // A published name carries its capitals ("GLM-5.3", "MiniMax-M3"); an all-lowercase
  // name that spells the slug is the id typed out again.
  if (name !== name.toLowerCase()) return false;
  const flat = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  return flat(name) === flat(id.slice(id.indexOf("/") + 1));
};
const derivedName = (id) =>
  id
    .slice(id.indexOf("/") + 1)
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const models = new Map();
const displayNames = new Map(); // canonical id -> the record whose name the catalog prints
const bySlug = new Map(); // lowercased slug -> canonical ids, for plans that omit canonical_model_id
for (const [providerId, provider] of Object.entries(dump)) {
  for (const m of Object.values(provider.models ?? {})) {
    const id = m.canonical_model_id ?? (m.id && RAW_MODEL_LABS[m.id] ? m.id : undefined);
    if (!id) continue;
    const lab = id.split("/")[0];
    const labName = LAB_NAMES[lab] ?? MODEL_LABS[id] ?? RAW_MODEL_LABS[id];
    if (!labName) continue;
    // Prefer the lab's own record: it carries release dates and exact limits; after
    // that, a record that names the model beats one that names a reseller.
    const owned = providerId === lab || providerId === `${lab}-cn`;
    const score =
      (owned ? 8 : 0) +
      (namesTheModel(m.name) ? 4 : 0) +
      (m.limit?.context ? 2 : 0) +
      (m.release_date ? 1 : 0);
    // Records that tie on rank disagree on the limits: the narrower window wins,
    // because a reseller advertises more than the model carries and the lab never
    // sells a shorter one. A lab that publishes more than any record says so in
    // registry/specs.json.
    const current = models.get(id);
    if (current) {
      // A variant of the model (`… Marathon`, `… Preview`) is another canonical's
      // business: a tied record only wins when it names the same model.
      const sameName = (m.name ?? "").trim().toLowerCase() === (current.rawName ?? "").trim().toLowerCase();
      const candidates = [
        [m.limit?.context, current.model.limit?.context],
        [m.limit?.output, current.model.limit?.output],
      ];
      const narrower =
        sameName &&
        (candidates[0][0] ?? 0) > 0 &&
        (candidates[0][0] ?? 0) <= (candidates[0][1] ?? 0) &&
        ((candidates[0][0] ?? 0) < (candidates[0][1] ?? 0) ||
          ((candidates[1][0] ?? 0) > 0 && (candidates[1][0] ?? 0) < (candidates[1][1] ?? 0)));
      if (current.score > score || (current.score === score && !narrower)) continue;
    }
    // The name comes from a record that names the model, preferring the lab's own.
    const names = namesTheModel(m.name) && !echoesId(m.name, id, m.id);
    const nameRank = (owned && names ? 2 : 0) + (names ? 1 : 0);
    if (nameRank > 0 && nameRank > (displayNames.get(id)?.rank ?? 0))
      displayNames.set(id, { rank: nameRank, name: m.name });
    const slug = id.slice(id.indexOf("/") + 1).toLowerCase();
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    if (!bySlug.get(slug).includes(id)) bySlug.get(slug).push(id);
    models.set(id, {
      score,
      rawName: m.name,
      model: applyEdits({
        id,
        name: m.name,
        lab: labName,
        kind: kindOf(m),
        weights: m.open_weights ? "open" : "closed",
        release_date: m.release_date,
        last_updated: m.last_updated,
        // Context is only published for language models; media models carry no limit field.
        ...(m.limit?.context
          ? { limit: { context: m.limit.context, ...(m.limit.output ? { output: m.limit.output } : {}) } }
          : {}),
        modalities: { input: m.modalities?.input ?? [], output: m.modalities?.output ?? [] },
        capabilities: {
          reasoning: Boolean(m.reasoning),
          tool_call: Boolean(m.tool_call),
          attachment: Boolean(m.attachment),
          ...(m.structured_output === undefined ? {} : { structured_output: Boolean(m.structured_output) }),
        },
        specs_source: {
          url: "https://models.dev/api.json",
          verified_at: VERIFIED_AT,
        },
      }),
    });
  }
}

// A lab's own record enters when the dump has no record of that id: same shape, same
// provenance, so nothing downstream reads it differently from a models.dev model.
for (const rec of injected) {
  if (dumpIds.has(rec.id)) continue;
  const { specs_source, weights_source, ...record } = rec;
  models.set(rec.id, {
    score: 0,
    rawName: rec.name,
    model: { ...record, ...(weights_source ? { weights_source } : {}), specs_source },
  });
  displayNames.set(rec.id, { rank: 99, name: rec.name });
  const slug = rec.id.slice(rec.id.indexOf("/") + 1).toLowerCase();
  if (!bySlug.has(slug)) bySlug.set(slug, []);
  if (!bySlug.get(slug).includes(rec.id)) bySlug.get(slug).push(rec.id);
}

// A record's name is only used when it names the model; otherwise the id speaks.
for (const [id, entry] of models)
  entry.model.name = nameOverrides.get(id)?.name ?? displayNames.get(id)?.name ?? derivedName(id);

const serves = new Map(); // model id -> plan ids
const unresolved = [];
const joinedBySlug = [];
// With --keep-models the join has to come from the same snapshot as the models:
// rebuilding it from the dump could leave a retained closed model with no plan.
const keptServed = new Map((kept?.plans ?? []).map((plan) => [plan.id, plan.served_model_ids]));
const plans = registry.plans.map((entry) => {
  const provider = dump[entry.id];
  const fact = curated.get(entry.id);
  // An aggregator without a models.dev provider entry can still be tracked from its
  // curated served list; without either source there is nothing to join.
  if (!provider && !fact?.served_model_ids?.length)
    throw new Error(`plan provider missing from models.dev dump: ${entry.id}`);
  const fromDump = () =>
    Object.values(provider?.models ?? {})
      .map((m) => {
        const resolved = resolveId(m, entry.id);
        if (!m.canonical_model_id) {
          if (resolved.startsWith(`${entry.id}/`)) unresolved.push({ plan: entry.id, served_as: m.id });
          else joinedBySlug.push({ plan: entry.id, served_as: m.id, model: resolved });
        }
        return resolved;
      })
      .filter((id, i, all) => all.indexOf(id) === i)
      .sort();
  const computed = fromDump(); // diagnostics describe the dump either way
  // An aggregator's models.dev entry lists every frontier model it resells; a
  // curated list records only what the vendor's own model page says it serves,
  // which is the catalog's scope.
  const served = fact?.served_model_ids ?? keptServed.get(entry.id) ?? computed;
  for (const id of served) {
    if (!serves.has(id)) serves.set(id, []);
    serves.get(id).push(entry.id);
  }
  return {
    id: entry.id,
    name: fact?.display_name ?? provider?.name ?? entry.id,
    operator: entry.operator,
    plan_type: entry.plan_type,
    market: entry.market,
    ...(fact?.source_language ? { source_language: fact.source_language } : {}),
    audience: entry.audience,
    official_url: entry.official_url,
    served_model_ids: served,
    compatible_clients: fact?.compatible_clients ?? [],
    tiers: fact?.tiers ?? [],
    plan_restrictions: fact?.plan_restrictions ?? [],
    ...(fact?.plan_restrictions_original
      ? { plan_restrictions_original: fact.plan_restrictions_original }
      : {}),
    privacy: fact?.privacy ?? {
      policy_operator: entry.operator,
      trains_on_data: notDeclared(entry.official_url),
      zdr: notDeclared(entry.official_url),
    },
    ...(fact?.privacy_overrides ? { privacy_overrides: fact.privacy_overrides } : {}),
    ...(fact?.pricing_source ? { pricing_source: fact.pricing_source } : {}),
    ...(fact?.price_published === undefined ? {} : { price_published: fact.price_published }),
    ...(fact?.superseded_by ? { superseded_by: fact.superseded_by } : {}),
    collection_status: fact?.collection_status ?? "pending",
    ...(fact?.notes ? { notes: fact.notes } : {}),
  };
});

function resolveId(model, planId) {
  if (model.canonical_model_id) return model.canonical_model_id;
  const slug = model.id.replace(/^.*\//, "").toLowerCase();
  const candidates = bySlug.get(slug) ?? [];
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    const own = candidates.find((id) => id.startsWith(`${planId.split("-")[0]}/`));
    return own ?? candidates[0];
  }
  return `${planId}/${model.id}`;
}

function kindOf(model) {
  const out = model.modalities?.output ?? [];
  const family = model.family ?? "";
  // \b keeps "kling" off "inkling": a family name is a word, not a substring.
  if (out.includes("video") || /\b(?:seedance|video|hailuo|kling)\b/i.test(family)) return "video_model";
  if (out.includes("audio") || /audio|tts|asr|speech/i.test(family)) return "audio_model";
  if (out.includes("image") || /image|flux|seedream/i.test(family)) return "image_model";
  return "llm";
}

function notDeclared(url) {
  return {
    status: "not_declared",
    snippet: "",
    source_url: url,
    verified_at: VERIFIED_AT,
    note: "No policy read yet; absence of a statement is not a negative.",
  };
}

const catalogModels =
  kept?.models?.map(applyEdits) ??
  [...models.values()]
    .map((v) => v.model)
    // Closed models only earn a page when a tracked plan actually serves them.
    .filter((m) => m.weights === "open" || serves.has(m.id))
    .sort((a, b) => a.id.localeCompare(b.id));

// A correction has to reach a model the edition carries: checking the dump instead
// would pass an id that --keep-models then drops, or fail one it keeps.
for (const id of weightOverrides.keys()) {
  if (!catalogModels.some((m) => m.id === id))
    throw new Error(`registry/weights.json corrects ${id}, which the catalog does not carry`);
}
for (const id of specsOverrides.keys()) {
  if (!catalogModels.some((m) => m.id === id))
    throw new Error(`registry/specs.json corrects ${id}, which the catalog does not carry`);
}
for (const id of nameOverrides.keys()) {
  if (!catalogModels.some((m) => m.id === id))
    throw new Error(`registry/names.json corrects ${id}, which the catalog does not carry`);
}
for (const id of lifecycleOverrides.keys()) {
  if (!catalogModels.some((m) => m.id === id))
    throw new Error(`registry/lifecycle.json marks ${id}, which the catalog does not carry`);
}

const catalog = {
  schema_version: 1,
  generated_at: `${VERIFIED_AT}T00:00:00.000Z`,
  sources: kept?.sources ?? [
    {
      name: "models.dev",
      url: "https://models.dev/api.json",
      fetched_at: `${VERIFIED_AT}T00:00:00Z`,
      sha256: createHash("sha256").update(raw).digest("hex"),
    },
  ],
  models: catalogModels,
  plans: plans.sort((a, b) => a.id.localeCompare(b.id)),
};

writeFileSync(OUT, `${JSON.stringify(catalog, null, 2)}\n`);

const open = catalog.models.filter((m) => m.weights === "open");
const closed = catalog.models.filter((m) => m.weights === "closed");
const servedOpen = open.filter((m) => serves.has(m.id));
const servedClosed = closed.filter((m) => serves.has(m.id));
const excludedClosed = [...models.values()]
  .map((v) => v.model)
  .filter((m) => m.weights === "closed" && !serves.has(m.id))
  .map((m) => m.id)
  .sort();
const stats = {
  models_total: catalog.models.length,
  models_open_weight: open.length,
  models_closed_weight: closed.length,
  plans_total: catalog.plans.length,
  plans_verified: catalog.plans.filter((p) => p.collection_status === "verified").length,
  open_weight_models_with_a_plan: servedOpen.length,
  open_weight_models_without_a_plan: open.length - servedOpen.length,
  closed_weight_models_with_a_plan: servedClosed.length,
  closed_weight_models_excluded: excludedClosed,
  models_by_lab: Object.fromEntries(
    [
      ...new Set([
        ...Object.values(LAB_NAMES),
        ...Object.values(MODEL_LABS),
        ...Object.values(RAW_MODEL_LABS),
        ...injected.map((rec) => rec.lab),
      ]),
    ].map((lab) => [
      lab,
      {
        total: catalog.models.filter((m) => m.lab === lab).length,
        open_weight: open.filter((m) => m.lab === lab).length,
        closed_weight: closed.filter((m) => m.lab === lab).length,
      },
    ]),
  ),
};
// The dump iteration order is not a contract; sorting keeps the report a reviewed diff.
const byKey = (a, b) => `${a.plan}|${a.served_as}`.localeCompare(`${b.plan}|${b.served_as}`);
writeFileSync(
  resolve(ROOT, "data/join-report.json"),
  `${JSON.stringify({ joined_by_slug: joinedBySlug.sort(byKey), unresolved: unresolved.sort(byKey) }, null, 2)}\n`,
);
writeFileSync(resolve(ROOT, "data/coverage.json"), `${JSON.stringify(stats, null, 2)}\n`);
console.log(JSON.stringify(stats, null, 2));
