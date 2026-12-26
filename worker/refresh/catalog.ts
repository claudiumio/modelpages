// Port of scripts/extract.mjs for the Worker: same catalog, no filesystem.
// Inputs are the models.dev dump, the editorial registry and the curated facts.

import type {
  Catalog,
  Claim,
  Market,
  Model,
  ModelKind,
  Plan,
  PlanPrivacyOverride,
  PlanTier,
  PlanType,
  Privacy,
  TrainsOnData,
  ZeroDataRetention,
} from "../../schema/model";

export interface RawModel {
  id: string;
  name?: string;
  canonical_model_id?: string;
  family?: string;
  open_weights?: boolean;
  release_date?: string;
  last_updated?: string;
  limit?: { context?: number; output?: number };
  modalities?: { input?: string[]; output?: string[] };
  reasoning?: boolean;
  tool_call?: boolean;
  attachment?: boolean;
  structured_output?: boolean;
}

export interface RawDump {
  [providerId: string]: { name?: string; doc?: string; models?: Record<string, RawModel> };
}

export interface RegistryEntry {
  id: string;
  operator: string;
  market: Market;
  plan_type: PlanType;
  audience: "individual" | "team";
  official_url: string;
}

export interface CuratedDoc {
  plan_id: string;
  display_name?: string;
  /** The models the vendor's own page lists, when its resale list runs wider. */
  served_model_ids?: string[];
  source_language?: "en" | "zh";
  price_published?: boolean;
  superseded_by?: string;
  collection_status?: "verified" | "pending";
  pricing_source?: { url: string; verified_at: string };
  tiers?: PlanTier[];
  plan_restrictions?: string[];
  plan_restrictions_original?: string[];
  privacy?: Privacy;
  /** One model the plan serves under terms that break its plan-wide claim. */
  privacy_overrides?: PlanPrivacyOverride[];
  notes?: string[];
  compatible_clients?: string[];
}

/** A weights correction read off the lab's own page, overriding models.dev's flag. */
export interface WeightsOverride {
  id: string;
  weights: Model["weights"];
  source_url: string;
  snippet: string;
  verified_at: string;
  note?: string;
}

/** Specs read off the lab's own page, overriding records that are not the lab's. */
export interface SpecsOverride {
  id: string;
  limit?: { context: number; output?: number };
  /** Modalities read off the same page, replacing the dump's arrays. */
  modalities?: Model["modalities"];
  /** Capability flags read off the same page; merged over the dump's record. */
  capabilities?: Partial<Model["capabilities"]>;
  source_url: string;
  snippet: string;
  verified_at: string;
  note?: string;
}

/** A model name read off the lab's own page, overriding the id models.dev picked. */
export interface NameOverride {
  id: string;
  name: string;
  source_url: string;
  verified_at: string;
  note?: string;
}

/** A lab's notice that the model is going away, keyed by catalog id. */
export interface LifecycleOverride {
  id: string;
  status: NonNullable<Model["lifecycle"]>["status"];
  ends_on?: string;
  /** Where the notice comes from; see `ModelLifecycle["source"]["origin"]`. */
  origin?: NonNullable<Model["lifecycle"]>["source"]["origin"];
  source_url: string;
  snippet: string;
  snippet_original?: string;
  verified_at: string;
  note?: string;
}

/** A lab's own record for a model models.dev does not carry yet; the dump wins when it does. */
export interface InjectedModel {
  id: string;
  name: string;
  lab: string;
  kind: Model["kind"];
  weights: Model["weights"];
  release_date?: string;
  last_updated?: string;
  limit?: Model["limit"];
  modalities: Model["modalities"];
  capabilities: Model["capabilities"];
  weights_source?: Model["weights_source"];
  specs_source: Model["specs_source"];
}

export interface Coverage {
  models_total: number;
  models_open_weight: number;
  models_closed_weight: number;
  plans_total: number;
  plans_verified: number;
  open_weight_models_with_a_plan: number;
  open_weight_models_without_a_plan: number;
  closed_weight_models_with_a_plan: number;
  closed_weight_models_excluded: string[];
  models_by_lab: Record<string, { total: number; open_weight: number; closed_weight: number }>;
}

export interface JoinReport {
  joined_by_slug: Array<{ plan: string; served_as: string; model: string }>;
  unresolved: Array<{ plan: string; served_as: string }>;
}

const LAB_NAMES: Record<string, string> = {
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
const MODEL_LABS: Record<string, string> = {
  "generalreasoning/relic-y2k-20b-chat": "General Reasoning",
  "mistral/mistral-5-flash": "Mistral AI",
  "mistral/mistral-5-nano": "Mistral AI",
  "nvidia/nemotron-labs-cascade-3-30b-a3b": "NVIDIA",
  "prime-intellect/intellect-4": "Prime Intellect",
};
// A record models.dev carries without a canonical id is admitted only when its raw
// id is listed here, so the dump's reseller records keep their own scope.
const RAW_MODEL_LABS: Record<string, string> = {
  "generalreasoning/relic-y2k-20b-chat": "General Reasoning",
  "perplexity/hydra-1-flash": "Perplexity",
  "nvidia/nemotron-labs-cascade-3-30b-a3b": "NVIDIA",
};

/** A record names the model, or it is one provider's own name for its service. */
const namesTheModel = (name?: string) =>
  Boolean(name) && !/[()/:]/.test(name as string) && !/\bfree\b/i.test(name as string);
/** A record that repeats an id back as its name ("deepseek-v4-pro", "kimi-k2-0905-preview")
 * says nothing about the model: it still counts for the limits, never for the name. */
const flatName = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const echoesId = (name: string, id: string, recordId?: string) => {
  if (name === recordId) return true;
  // A published name carries its capitals ("GLM-5.3", "MiniMax-M3"); an all-lowercase
  // name that spells the slug is the id typed out again.
  if (name !== name.toLowerCase()) return false;
  return flatName(name) === flatName(id.slice(id.indexOf("/") + 1));
};
const derivedName = (id: string) =>
  id
    .slice(id.indexOf("/") + 1)
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

export function kindOf(model: RawModel): ModelKind {
  const out = model.modalities?.output ?? [];
  const family = model.family ?? "";
  // \b keeps "kling" off "inkling": a family name is a word, not a substring.
  if (out.includes("video") || /\b(?:seedance|video|hailuo|kling)\b/i.test(family)) return "video_model";
  if (out.includes("audio") || /audio|tts|asr|speech/i.test(family)) return "audio_model";
  if (out.includes("image") || /image|flux|seedream/i.test(family)) return "image_model";
  return "llm";
}

function notDeclared<T>(url: string, today: string): Claim<T> {
  return {
    status: "not_declared",
    snippet: "",
    source_url: url,
    verified_at: today,
    note: "No policy read yet; absence of a statement is not a negative.",
  };
}

export function buildCatalog(input: {
  dump: RawDump;
  registry: RegistryEntry[];
  curated: CuratedDoc[];
  weights?: WeightsOverride[];
  names?: NameOverride[];
  specs?: SpecsOverride[];
  lifecycle?: LifecycleOverride[];
  models?: InjectedModel[];
  today: string;
  dumpSha: string;
}): {
  catalog: Catalog;
  coverage: Coverage;
  joinReport: JoinReport;
  weightsDropped: string[];
  namesDropped: string[];
  lifecycleDropped: string[];
} {
  const {
    dump,
    registry,
    curated: curatedList,
    weights = [],
    names = [],
    specs = [],
    lifecycle = [],
    models: injected = [],
    today,
    dumpSha,
  } = input;
  const curated = new Map(curatedList.map((doc) => [doc.plan_id, doc]));
  const weightOverrides = new Map(weights.map((w) => [w.id, w]));
  const nameOverrides = new Map(names.map((n) => [n.id, n]));
  const specsOverrides = new Map(specs.map((s) => [s.id, s]));
  const applyWeights = (model: Model): Model => {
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

  const applyName = (model: Model): Model => {
    const patch = nameOverrides.get(model.id);
    return patch ? { ...model, name: patch.name } : model;
  };

  // A lab that published the end of a model keeps the notice beside the badge, and
  // the directory reads the status from the model, never from models.dev's provider flag.
  const lifecycleOverrides = new Map(lifecycle.map((l) => [l.id, l]));
  const applyLifecycle = (model: Model): Model => {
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
  // Specs the lab publishes and the dump does not carry replace the record's numbers
  // and move the source link to the page that prints them.
  const applySpecs = (model: Model): Model => {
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
  const applyEdits = (model: Model) => applyName(applyWeights(applySpecs(applyLifecycle(model))));

  // Every id the dump carries, before the lab allow-list drops any of them: an
  // editorial record retires against what models.dev published, not against what
  // this catalog chose to ingest.
  const dumpIds = new Set<string>();
  for (const provider of Object.values(dump))
    for (const m of Object.values(provider.models ?? {})) {
      if (m.canonical_model_id) dumpIds.add(m.canonical_model_id);
      if (m.id?.includes("/")) dumpIds.add(m.id);
    }

  const models = new Map<string, { score: number; model: Model; rawName?: string }>();
  const displayNames = new Map<string, { rank: number; name: string }>();
  const bySlug = new Map<string, string[]>();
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
      // Records that tie on rank disagree on the limits. The narrower window wins:
      // a reseller advertises more than the model carries, the lab never sells a
      // shorter one. A variant (`… Marathon`, `… Preview`) is another canonical's
      // business, so a tied record only wins when it names the same model, and a
      // lab that publishes more than any record does says so in registry/specs.json.
      const current = models.get(id);
      if (current) {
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
      const names = namesTheModel(m.name) && !echoesId(m.name as string, id, m.id);
      const nameRank = (owned && names ? 2 : 0) + (names ? 1 : 0);
      if (nameRank > 0 && nameRank > (displayNames.get(id)?.rank ?? 0))
        displayNames.set(id, { rank: nameRank, name: m.name as string });
      const slug = id.slice(id.indexOf("/") + 1).toLowerCase();
      if (!bySlug.has(slug)) bySlug.set(slug, []);
      if (!bySlug.get(slug)?.includes(id)) bySlug.get(slug)?.push(id);
      models.set(id, {
        score,
        rawName: m.name,
        model: applyEdits({
          id,
          name: m.name ?? id,
          lab: labName,
          kind: kindOf(m),
          weights: m.open_weights ? "open" : "closed",
          ...(m.release_date ? { release_date: m.release_date } : {}),
          ...(m.last_updated ? { last_updated: m.last_updated } : {}),
          ...(m.limit?.context
            ? { limit: { context: m.limit.context, ...(m.limit.output ? { output: m.limit.output } : {}) } }
            : {}),
          modalities: {
            input: (m.modalities?.input ?? []) as Model["modalities"]["input"],
            output: (m.modalities?.output ?? []) as Model["modalities"]["output"],
          },
          capabilities: {
            reasoning: Boolean(m.reasoning),
            tool_call: Boolean(m.tool_call),
            attachment: Boolean(m.attachment),
            ...(m.structured_output === undefined ? {} : { structured_output: Boolean(m.structured_output) }),
          },
          specs_source: { url: "https://models.dev/api.json", verified_at: today },
        }),
      });
    }
  }

  const resolveId = (model: RawModel, planId: string): string => {
    if (model.canonical_model_id) return model.canonical_model_id;
    const slug = model.id.replace(/^.*\//, "").toLowerCase();
    const candidates = bySlug.get(slug) ?? [];
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) {
      const own = candidates.find((id) => id.startsWith(`${planId.split("-")[0]}/`));
      return own ?? candidates[0];
    }
    return `${planId}/${model.id}`;
  };

  // A lab's own record enters when the dump has no record of that id: same shape,
  // same provenance, so nothing downstream reads it differently.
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
    if (!bySlug.get(slug)?.includes(rec.id)) bySlug.get(slug)?.push(rec.id);
  }

  // A record's name is only used when it names the model; otherwise the id speaks.
  for (const [id, entry] of models)
    entry.model.name = nameOverrides.get(id)?.name ?? displayNames.get(id)?.name ?? derivedName(id);

  const serves = new Map<string, string[]>();
  const unresolved: JoinReport["unresolved"] = [];
  const joinedBySlug: JoinReport["joined_by_slug"] = [];
  const plans: Plan[] = registry.map((entry) => {
    const provider = dump[entry.id];
    const fact = curated.get(entry.id);
    if (!provider && !fact?.served_model_ids?.length)
      throw new Error(`plan provider missing from models.dev dump: ${entry.id}`);
    const computed = Object.values(provider?.models ?? {})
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
    // An aggregator's models.dev entry lists every frontier model it resells; a
    // curated list records only what the vendor's own model page says it serves,
    // which is the catalog's scope.
    const served = fact?.served_model_ids ?? computed;
    for (const id of served) {
      if (!serves.has(id)) serves.set(id, []);
      serves.get(id)?.push(entry.id);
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
        trains_on_data: notDeclared<TrainsOnData>(entry.official_url, today),
        zdr: notDeclared<ZeroDataRetention>(entry.official_url, today),
      },
      ...(fact?.privacy_overrides ? { privacy_overrides: fact.privacy_overrides } : {}),
      ...(fact?.pricing_source ? { pricing_source: fact.pricing_source } : {}),
      ...(fact?.price_published === undefined ? {} : { price_published: fact.price_published }),
      ...(fact?.superseded_by ? { superseded_by: fact.superseded_by } : {}),
      collection_status: fact?.collection_status ?? "pending",
      ...(fact?.notes ? { notes: fact.notes } : {}),
    };
  });

  // A correction whose model left the dump is not applied; the run says so instead
  // of reverting the badge with no trace.
  const weightsDropped = weights.filter((w) => !models.has(w.id)).map((w) => w.id);
  const namesDropped = names.filter((n) => !models.has(n.id)).map((n) => n.id);
  const lifecycleDropped = lifecycle.filter((l) => !models.has(l.id)).map((l) => l.id);

  const catalog: Catalog = {
    schema_version: 1,
    generated_at: `${today}T00:00:00.000Z`,
    sources: [
      {
        name: "models.dev",
        url: "https://models.dev/api.json",
        fetched_at: `${today}T00:00:00Z`,
        sha256: dumpSha,
      },
    ],
    models: [...models.values()]
      .map((v) => v.model)
      .filter((m) => m.weights === "open" || serves.has(m.id))
      .sort((a, b) => a.id.localeCompare(b.id)),
    plans: plans.sort((a, b) => a.id.localeCompare(b.id)),
  };

  const open = catalog.models.filter((m) => m.weights === "open");
  const closed = catalog.models.filter((m) => m.weights === "closed");
  const servedOpen = open.filter((m) => serves.has(m.id));
  const servedClosed = closed.filter((m) => serves.has(m.id));
  const excludedClosed = [...models.values()]
    .map((v) => v.model)
    .filter((m) => m.weights === "closed" && !serves.has(m.id))
    .map((m) => m.id)
    .sort();

  const coverage: Coverage = {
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
  const byKey = (a: { plan: string; served_as: string }, b: { plan: string; served_as: string }) =>
    `${a.plan}|${a.served_as}`.localeCompare(`${b.plan}|${b.served_as}`);
  return {
    catalog,
    coverage,
    joinReport: { joined_by_slug: joinedBySlug.sort(byKey), unresolved: unresolved.sort(byKey) },
    weightsDropped,
    namesDropped,
    lifecycleDropped,
  };
}
