import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Catalog, Model, Plan } from "../../schema/model";
import { buildCatalog, type CuratedDoc, type RawDump } from "./catalog";
import { findMissing, literalPresent, verifyPlanPage, verifySources } from "./pages";
import {
  diffCatalogs,
  publishSnapshot,
  readCurrentSnapshot,
  recordRejectedRun,
  revertSnapshot,
  sha256Hex,
} from "./snapshot";
import { completenessErrors, validateCatalog } from "./validate";

const model = (id: string, extra: Partial<Model> = {}): Model => ({
  id,
  name: id,
  lab: "Zhipu AI",
  kind: "llm",
  weights: "open",
  limit: { context: 1000 },
  modalities: { input: ["text"], output: ["text"] },
  capabilities: { reasoning: true, tool_call: true, attachment: false },
  specs_source: { url: "https://models.dev/api.json", verified_at: "2026-12-15" },
  ...extra,
});

const catalog = (models: Model[], plans: Plan[] = []): Catalog => ({
  schema_version: 1,
  generated_at: "2026-12-15T00:00:00.000Z",
  sources: [{ name: "models.dev", url: "https://models.dev/api.json", fetched_at: "2026-12-15T00:00:00Z" }],
  models,
  plans,
});

const plan = (overrides: Partial<Plan> = {}): Plan => ({
  id: "acme-coding-plan",
  name: "ACME Coding Plan",
  operator: "ACME",
  plan_type: "coding_plan",
  market: "intl",
  audience: "individual",
  official_url: "https://acme.dev/plan",
  served_model_ids: ["zhipuai/glm-5.3"],
  compatible_clients: ["Cursor"],
  tiers: [
    {
      name: "Pro",
      price: [{ amount: 18, currency: "USD", period: "month", as_published: "$18/month" }],
      quotas: [{ window: "5h", limit_raw: "2,000 credits", unit: "credits" }],
      restrictions: [],
    },
  ],
  privacy: {
    policy_operator: "ACME",
    trains_on_data: {
      status: "not_declared",
      snippet: "",
      source_url: "https://acme.dev/privacy",
      verified_at: "2026-12-14",
    },
    zdr: {
      status: "not_declared",
      snippet: "",
      source_url: "https://acme.dev/privacy",
      verified_at: "2026-12-14",
    },
  },
  pricing_source: { url: "https://acme.dev/pricing", verified_at: "2026-12-14" },
  collection_status: "verified",
  plan_restrictions: [],
  ...overrides,
});

const curated: CuratedDoc = {
  plan_id: "acme-coding-plan",
  collection_status: "verified",
  pricing_source: { url: "https://acme.dev/pricing", verified_at: "2026-12-14" },
  tiers: [
    {
      name: "Pro",
      price: [{ amount: 18, currency: "USD", period: "month", as_published: "$18/month" }],
      quotas: [{ window: "5h", limit_raw: "2,000 credits", unit: "credits" }],
      restrictions: [],
    },
  ],
  privacy: plan().privacy,
  compatible_clients: ["Cursor"],
};

const dump = (extraModel = false): RawDump => ({
  zhipuai: {
    name: "Zhipu AI",
    models: {
      "glm-5.3": {
        id: "glm-5.3",
        name: "GLM-5.3",
        canonical_model_id: "zhipuai/glm-5.3",
        limit: { context: 1_000_000, output: 128_000 },
        modalities: { input: ["text"], output: ["text"] },
        open_weights: true,
        release_date: "2026-01-01",
      },
      ...(extraModel
        ? {
            "glm-9": {
              id: "glm-9",
              name: "GLM-9",
              canonical_model_id: "zhipuai/glm-9",
              limit: { context: 2_000_000 },
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
              release_date: "2026-12-15",
            },
          }
        : {}),
    },
  },
  "acme-coding-plan": {
    name: "ACME Coding Plan",
    models: { pro: { id: "pro", name: "Pro", canonical_model_id: "zhipuai/glm-5.3" } },
  },
});

const registry = [
  {
    id: "acme-coding-plan",
    operator: "ACME",
    market: "intl" as const,
    plan_type: "coding_plan" as const,
    audience: "individual" as const,
    official_url: "https://acme.dev/plan",
  },
];

describe("catalog build", () => {
  it("joins the registry plan to the models the provider serves", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    expect(built.catalog.models.map((m) => m.id)).toEqual(["zhipuai/glm-5.3"]);
    expect(built.catalog.plans[0].served_model_ids).toEqual(["zhipuai/glm-5.3"]);
    expect(built.catalog.plans[0].tiers[0].price[0].as_published).toBe("$18/month");
    expect(built.coverage.models_total).toBe(1);
    expect(built.coverage.plans_verified).toBe(1);
  });

  it("keeps a plan absent from models.dev when its curation pins the served models", () => {
    const built = buildCatalog({
      dump: dump(),
      registry: [
        {
          id: "opendesign-go",
          operator: "OpenDesign",
          market: "intl",
          plan_type: "app_membership",
          audience: "individual",
          official_url: "https://open-design.ai/pricing/",
        },
      ],
      curated: [
        {
          plan_id: "opendesign-go",
          display_name: "OpenDesign Go",
          collection_status: "verified",
          pricing_source: { url: "https://open-design.ai/pricing.md", verified_at: "2026-12-22" },
          tiers: [],
          privacy: plan().privacy,
          compatible_clients: [],
          served_model_ids: ["zhipuai/glm-5.3"],
        },
      ],
      today: "2026-12-22",
      dumpSha: "0".repeat(64),
    });
    expect(built.catalog.plans[0]).toMatchObject({
      id: "opendesign-go",
      name: "OpenDesign Go",
      served_model_ids: ["zhipuai/glm-5.3"],
    });
    expect(built.coverage.plans_verified).toBe(1);
  });

  it("refuses a plan absent from models.dev with no curated served models", () => {
    expect(() =>
      buildCatalog({
        dump: dump(),
        registry: [
          {
            id: "opendesign-go",
            operator: "OpenDesign",
            market: "intl",
            plan_type: "app_membership",
            audience: "individual",
            official_url: "https://open-design.ai/pricing/",
          },
        ],
        curated: [],
        today: "2026-12-22",
        dumpSha: "0".repeat(64),
      }),
    ).toThrow("plan provider missing from models.dev dump: opendesign-go");
  });

  it("reads a family name as a word, so inkling stays a language model", () => {
    const built = buildCatalog({
      dump: {
        thinkingmachines: {
          name: "Thinking Machines Lab",
          models: {
            "inkling-2-mini": {
              id: "inkling-2-mini",
              name: "Inkling 2 Mini",
              family: "inkling",
              canonical_model_id: "thinkingmachines/inkling-2-mini",
              limit: { context: 1_048_576 },
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
            },
            "kling-2": {
              id: "kling-2",
              name: "Kling 2",
              family: "kling-2",
              canonical_model_id: "thinkingmachines/kling-2",
              modalities: { input: ["text"], output: ["video"] },
              open_weights: true,
            },
          },
        },
      },
      registry: [],
      curated: [],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const kind = (id: string) => built.catalog.models.find((m) => m.id === id)?.kind;
    expect(kind("thinkingmachines/inkling-2-mini")).toBe("llm");
    expect(kind("thinkingmachines/kling-2")).toBe("video_model");
  });

  it("prints a model's own privacy clause instead of the plan's rule", () => {
    const claim = (value: "yes" | "no", snippet: string) => ({
      status: "declared" as const,
      value,
      snippet,
      source_url: "https://opencode.ai/docs/go/",
      verified_at: "2026-12-18",
    });
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [
        {
          ...curated,
          privacy: {
            policy_operator: "OpenCode",
            trains_on_data: claim(
              "no",
              "Our providers follow a zero-retention policy and do not use your data for model training.",
            ),
            zdr: claim(
              "yes",
              "Our providers follow a zero-retention policy and do not use your data for model training.",
            ),
          },
          privacy_overrides: [
            {
              model_id: "zhipuai/glm-5.3",
              trains_on_data: claim(
                "yes",
                "Beam Contributor: Free in exchange for permission to use your prompts and completions to train models.",
              ),
              zdr: claim(
                "no",
                "Beam Contributor: Data is retained for 30 days in accordance with Reflection's Terms of Service.",
              ),
            },
          ],
        },
      ],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const plan = built.catalog.plans[0];
    expect(plan.privacy.trains_on_data.value).toBe("no");
    expect(plan.privacy_overrides?.[0].model_id).toBe("zhipuai/glm-5.3");
    expect(plan.privacy_overrides?.[0].trains_on_data.value).toBe("yes");
  });

  it("never lets a reseller's record name a model or cap its context", () => {
    const built = buildCatalog({
      dump: {
        "llmgateway-providers": {
          name: "LLM Gateway",
          models: {
            "qwen/qwen3-30b-a3b": {
              id: "qwen/qwen3-30b-a3b",
              name: "Qwen3 30B A3B (greenference)",
              canonical_model_id: "alibaba/qwen3-30b-a3b",
              limit: { context: 8_192, output: 4_096 },
              release_date: "2025-04-28",
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
            },
            "org/qwen3-30b-a3b": {
              id: "org/qwen3-30b-a3b",
              name: "Qwen/qwen3-30b-a3b",
              canonical_model_id: "alibaba/qwen3-30b-a3b",
              limit: { context: 131_072, output: 32_768 },
              release_date: "2025-04-28",
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
            },
            "qwen3-30b-a3b": {
              id: "qwen3-30b-a3b",
              name: "Qwen3 30B A3B",
              canonical_model_id: "alibaba/qwen3-30b-a3b",
              limit: { context: 40_960, output: 16_384 },
              release_date: "2025-04-28",
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
            },
            "qwen3-30b-a3b-free": {
              id: "qwen3-30b-a3b-free",
              name: "Qwen3 30B A3B Free",
              canonical_model_id: "alibaba/qwen3-30b-a3b",
              limit: { context: 40_960, output: 16_384 },
              release_date: "2025-04-28",
              modalities: { input: ["text"], output: ["text"] },
              open_weights: true,
            },
          },
        },
      },
      registry: [],
      curated: [],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const qwen = built.catalog.models.find((m) => m.id === "alibaba/qwen3-30b-a3b");
    expect(qwen?.name).toBe("Qwen3 30B A3B");
    expect(qwen?.limit).toEqual({ context: 40_960, output: 16_384 });
  });

  it("prefers the narrower window among records that name the model, never a variant", () => {
    const rec = (id: string, name: string, context: number, output: number) => ({
      id,
      name,
      canonical_model_id: "alibaba/qwen3-8b",
      limit: { context, output },
      release_date: "2025-04-28",
      modalities: { input: ["text"], output: ["text"] },
      open_weights: true,
    });
    const built = buildCatalog({
      dump: {
        a: { name: "A", models: { "qwen3-8b": rec("qwen3-8b", "Qwen3 8B", 40_960, 16_384) } },
        b: { name: "B", models: { "qwen3-8b": rec("qwen3-8b", "Qwen3 8B", 131_072, 32_768) } },
        c: { name: "C", models: { "qwen3-8b": rec("qwen3-8b", "Qwen3 8B", 8_192, 4_096) } },
        d: {
          name: "D",
          models: {
            "qwen3-8b-marathon": rec("qwen3-8b-marathon", "Qwen3 8B Marathon", 5_000_000, 5_000_000),
          },
        },
      },
      registry: [],
      curated: [],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const qwen = built.catalog.models.find((m) => m.id === "alibaba/qwen3-8b");
    // 8,192 is the narrowest, and the 5M "Marathon" record names another model.
    expect(qwen?.limit).toEqual({ context: 8_192, output: 4_096 });
    expect(qwen?.name).toBe("Qwen3 8B");
  });

  it("takes a context window from the lab's page when the dump carries none of its records", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      specs: [
        {
          id: "zhipuai/glm-5.3",
          limit: { context: 2_000_000, output: 128_000 },
          source_url: "https://huggingface.co/zai-org/GLM-5.3",
          snippet: "Context Length: 2,000,000 tokens natively",
          verified_at: "2026-12-18",
        },
      ],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const glm = built.catalog.models.find((m) => m.id === "zhipuai/glm-5.3");
    expect(glm?.limit).toEqual({ context: 2_000_000, output: 128_000 });
    expect(glm?.specs_source).toEqual({
      url: "https://huggingface.co/zai-org/GLM-5.3",
      verified_at: "2026-12-18",
      snippet: "Context Length: 2,000,000 tokens natively",
    });
  });

  it("keeps a new model from the dump without any editorial step", () => {
    const built = buildCatalog({
      dump: dump(true),
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    expect(built.catalog.models.map((m) => m.id)).toContain("zhipuai/glm-9");
  });

  it("carries a lab's own record for a model the dump does not have", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      models: [
        {
          id: "meta/muse-glimmer-1.5-30b",
          name: "Muse Glimmer 1.5",
          lab: "Meta",
          kind: "llm",
          weights: "open",
          release_date: "2026-12-18",
          limit: { context: 1_048_576 },
          modalities: { input: ["text", "image", "video"], output: ["text"] },
          capabilities: { reasoning: true, tool_call: true, attachment: true },
          weights_source: {
            url: "https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B",
            snippet: "**License:** Apache 2.0",
            verified_at: "2026-12-18",
          },
          specs_source: {
            url: "https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B",
            verified_at: "2026-12-18",
            snippet: "| **Supported modalities** | Input: text + image + video, Output: text |",
          },
        },
      ],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const glimmer = built.catalog.models.find((m) => m.id === "meta/muse-glimmer-1.5-30b");
    expect(glimmer).toMatchObject({
      name: "Muse Glimmer 1.5",
      lab: "Meta",
      weights: "open",
      kind: "llm",
      release_date: "2026-12-18",
      limit: { context: 1_048_576 },
      weights_source: { snippet: "**License:** Apache 2.0" },
    });
    expect(glimmer?.specs_source.url).toBe("https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B");
    expect(built.coverage.models_by_lab.Meta).toEqual({ total: 1, open_weight: 1, closed_weight: 0 });
    expect(validateCatalog(built.catalog).errors).toEqual([]);
  });

  it("lets the dump win once it carries the id of an injected record", () => {
    const built = buildCatalog({
      dump: dump(true),
      registry,
      curated: [curated],
      models: [
        {
          id: "zhipuai/glm-9",
          name: "An editorial guess at GLM-9",
          lab: "Zhipu AI",
          kind: "llm",
          weights: "open",
          limit: { context: 1_000 },
          modalities: { input: ["text"], output: ["text"] },
          capabilities: { reasoning: false, tool_call: false, attachment: false },
          specs_source: { url: "https://example.dev/glm-9", verified_at: "2026-12-15" },
        },
      ],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    const glm9 = built.catalog.models.filter((m) => m.id === "zhipuai/glm-9");
    expect(glm9).toHaveLength(1);
    expect(glm9[0]).toMatchObject({ name: "GLM-9", limit: { context: 2_000_000 } });
    expect(glm9[0].specs_source.url).toBe("https://models.dev/api.json");
  });

  it("retires an injected record against the dump, not against the lab allow-list", () => {
    // Meta is not in LAB_NAMES, so the dump loop drops this provider's model; the
    // record must still retire, or the editorial copy would outrank models.dev forever.
    const withMeta = dump();
    withMeta.meta = {
      name: "Meta",
      models: {
        glimmer: {
          id: "muse-glimmer-1.5-30b",
          name: "Muse Glimmer 1.5",
          canonical_model_id: "meta/muse-glimmer-1.5-30b",
          limit: { context: 131_072 },
          modalities: { input: ["text"], output: ["text"] },
          open_weights: true,
        },
      },
    };
    const built = buildCatalog({
      dump: withMeta,
      registry,
      curated: [curated],
      models: [
        {
          id: "meta/muse-glimmer-1.5-30b",
          name: "Muse Glimmer 1.5",
          lab: "Meta",
          kind: "llm",
          weights: "open",
          limit: { context: 1_048_576 },
          modalities: { input: ["text"], output: ["text"] },
          capabilities: { reasoning: true, tool_call: true, attachment: true },
          specs_source: {
            url: "https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B",
            verified_at: "2026-12-18",
          },
        },
      ],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    expect(built.catalog.models.find((m) => m.id === "meta/muse-glimmer-1.5-30b")).toBeUndefined();
  });

  it("takes capability flags from a specs entry the dump contradicts", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      specs: [
        {
          id: "zhipuai/glm-5.3",
          capabilities: { reasoning: true, tool_call: true },
          source_url: "https://huggingface.co/zai-org/GLM-5.3",
          snippet: "Thinking mode is available on every call.",
          verified_at: "2026-12-18",
        },
      ],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const glm = built.catalog.models.find((m) => m.id === "zhipuai/glm-5.3");
    expect(glm?.capabilities).toMatchObject({ reasoning: true, tool_call: true });
    // A capability-only entry leaves the limits the dump carries alone.
    expect(glm?.limit).toEqual({ context: 1_000_000, output: 128_000 });
  });

  it("takes modalities from a specs entry the dump omits", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      specs: [
        {
          id: "zhipuai/glm-5.3",
          modalities: { input: ["text", "image", "video"], output: ["text"] },
          source_url: "https://huggingface.co/zai-org/GLM-5.3",
          snippet: "The model accepts text, image and video inputs.",
          verified_at: "2026-12-18",
        },
      ],
      today: "2026-12-18",
      dumpSha: "0".repeat(64),
    });
    const glm = built.catalog.models.find((m) => m.id === "zhipuai/glm-5.3");
    expect(glm?.modalities).toEqual({ input: ["text", "image", "video"], output: ["text"] });
    expect(glm?.limit).toEqual({ context: 1_000_000, output: 128_000 });
  });

  it("does not print an id back as a model name", () => {
    const withEcho = dump();
    withEcho.zhipuai.models = {
      ...withEcho.zhipuai.models,
      "glm-7": {
        id: "glm-7",
        name: "glm-7",
        canonical_model_id: "zhipuai/glm-7",
        limit: { context: 32_000 },
        modalities: { input: ["text"], output: ["text"] },
        open_weights: true,
      },
    };
    const built = buildCatalog({
      dump: withEcho,
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    const glm7 = built.catalog.models.find((m) => m.id === "zhipuai/glm-7");
    expect(glm7?.name).toBe("Glm 7");
    expect(glm7?.limit).toEqual({ context: 32_000 });
  });

  it("takes a weights correction from the registry over models.dev's flag", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      weights: [
        {
          id: "zhipuai/glm-5.3",
          weights: "closed",
          source_url: "https://huggingface.co/zai-org/GLM-5.3",
          snippet: "We plan to open-source the model weights after safety hardening.",
          verified_at: "2026-12-15",
        },
      ],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    const glm = built.catalog.models.find((m) => m.id === "zhipuai/glm-5.3");
    expect(glm?.weights).toBe("closed");
    expect(glm?.weights_source).toEqual({
      url: "https://huggingface.co/zai-org/GLM-5.3",
      snippet: "We plan to open-source the model weights after safety hardening.",
      verified_at: "2026-12-15",
    });
    expect(built.coverage.models_closed_weight).toBe(1);
    expect(built.weightsDropped).toEqual([]);
  });

  it("reports a weights correction whose model left the dump instead of reverting it silently", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      weights: [
        {
          id: "zhipuai/glm-9",
          weights: "open",
          source_url: "https://huggingface.co/zai-org/GLM-9",
          snippet: "The model weights are published on Hugging Face.",
          verified_at: "2026-12-15",
        },
      ],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    expect(built.weightsDropped).toEqual(["zhipuai/glm-9"]);
  });

  it("takes a model name correction from the registry over the id the picker read first", () => {
    const collision: RawDump = {
      ...dump(),
      deepseek: {
        name: "DeepSeek",
        models: {
          "deepseek-v4-flash": {
            id: "deepseek-v4-flash",
            name: "DeepSeek V4 Flash",
            canonical_model_id: "deepseek/deepseek-v4.1-flash-1214",
            limit: { context: 1_048_576, output: 393_216 },
            modalities: { input: ["text", "image"], output: ["text"] },
            open_weights: true,
            release_date: "2026-12-14",
          },
          "deepseek-flash": {
            id: "deepseek-flash",
            name: "DeepSeek V4.1 Flash 1214",
            canonical_model_id: "deepseek/deepseek-v4.1-flash-1214",
            limit: { context: 1_048_576, output: 393_216 },
            modalities: { input: ["text", "image"], output: ["text"] },
            open_weights: true,
            release_date: "2026-12-14",
          },
        },
      },
    };
    const built = buildCatalog({
      dump: collision,
      registry,
      curated: [curated],
      names: [
        {
          id: "deepseek/deepseek-v4.1-flash-1214",
          name: "DeepSeek V4.1 Flash 1214",
          source_url: "https://api-docs.deepseek.com/quick_start/pricing",
          verified_at: "2026-12-15",
        },
      ],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    const flash = built.catalog.models.find((m) => m.id === "deepseek/deepseek-v4.1-flash-1214");
    expect(flash?.name).toBe("DeepSeek V4.1 Flash 1214");
    expect(flash?.limit).toEqual({ context: 1_048_576, output: 393_216 });
    expect(flash?.modalities).toEqual({ input: ["text", "image"], output: ["text"] });
    expect(flash?.weights).toBe("open");
    expect(built.namesDropped).toEqual([]);
  });

  it("names the 1214 from the picker's first id when the registry has no correction for it", () => {
    const built = buildCatalog({
      dump: {
        ...dump(),
        deepseek: {
          name: "DeepSeek",
          models: {
            "deepseek-v4-flash": {
              id: "deepseek-v4-flash",
              name: "DeepSeek V4 Flash",
              canonical_model_id: "deepseek/deepseek-v4.1-flash-1214",
              limit: { context: 1_048_576 },
              open_weights: true,
            },
            "deepseek-flash": {
              id: "deepseek-flash",
              name: "DeepSeek V4.1 Flash 1214",
              canonical_model_id: "deepseek/deepseek-v4.1-flash-1214",
              limit: { context: 1_048_576 },
              open_weights: true,
            },
          },
        },
      },
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    const flash = built.catalog.models.find((m) => m.id === "deepseek/deepseek-v4.1-flash-1214");
    expect(flash?.name).toBe("DeepSeek V4 Flash");
  });

  it("records a plan model that resolves to no catalog model instead of dropping it", () => {
    const built = buildCatalog({
      dump: {
        ...dump(),
        "acme-coding-plan": { name: "ACME", models: { ghost: { id: "ghost", name: "Ghost" } } },
      },
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    expect(built.joinReport.unresolved).toEqual([{ plan: "acme-coding-plan", served_as: "ghost" }]);
  });
});

describe("validation", () => {
  it("passes a catalog built from curated facts", () => {
    const built = buildCatalog({
      dump: dump(),
      registry,
      curated: [curated],
      today: "2026-12-15",
      dumpSha: "0".repeat(64),
    });
    expect(validateCatalog(built.catalog).errors).toEqual([]);
  });

  it("refuses a price whose printed string does not carry the amount", () => {
    const broken = catalog(
      [model("zhipuai/glm-5.3")],
      [
        plan({
          tiers: [
            {
              name: "Pro",
              price: [{ amount: 18, currency: "USD", period: "month", as_published: "$80/month" }],
              quotas: [],
              restrictions: [],
            },
          ],
        }),
      ],
    );
    expect(validateCatalog(broken).errors.join("\n")).toContain("does not print the amount 18");
  });

  it("refuses a declared privacy claim without a verbatim snippet", () => {
    const broken = catalog(
      [model("zhipuai/glm-5.3")],
      [
        plan({
          privacy: {
            ...plan().privacy,
            trains_on_data: {
              status: "declared",
              value: "no",
              snippet: "",
              source_url: "https://acme.dev/privacy",
              verified_at: "2026-12-14",
            },
          },
        }),
      ],
    );
    expect(validateCatalog(broken).errors.join("\n")).toContain(
      "trains_on_data is declared without value and snippet",
    );
  });

  it("refuses a closed-weight model no plan serves", () => {
    const broken = catalog([model("zhipuai/glm-5.3", { weights: "closed" })]);
    expect(validateCatalog(broken).errors.join("\n")).toContain("closed-weight model listed without a plan");
  });

  it("runs the same JSON schema the CI gate runs, so a shape change cannot be published", () => {
    const hologram = catalog([
      model("a/b", {
        modalities: { input: ["text", "hologram"] as Model["modalities"]["input"], output: ["text"] },
      }),
    ]);
    expect(validateCatalog(hologram).errors.join("\n")).toContain(
      "schema /models/0/modalities/input/1: must be equal to one of the allowed values",
    );

    const extraField = catalog([{ ...model("a/b"), pricing_note: "free" } as Model]);
    expect(validateCatalog(extraField).errors.join("\n")).toContain("schema /models/0");
    expect(validateCatalog(extraField).errors.join("\n")).toContain("(pricing_note)");
  });

  it("blocks a truncated dump from replacing a fuller snapshot", () => {
    const previous = catalog([model("a/1"), model("a/2"), model("a/3"), model("a/4")], [plan()]);
    const next = catalog([model("a/1")], [plan()]);
    expect(completenessErrors(previous, next).length).toBeGreaterThan(0);
    expect(
      completenessErrors(previous, catalog([model("a/1"), model("a/2"), model("a/3")], [plan()])),
    ).toEqual([]);
  });
});

describe("vendor page check", () => {
  it("confirms the recorded prices are still printed", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      { fetchText: async () => "<p>Pro $18 / month</p>" },
      "2026-12-15",
    );
    expect(result).toMatchObject({ status: "ok", method: "http" });
    expect(result.observed).toEqual(["18"]);
  });

  it("flags a page that answers 404 and keeps the record", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      {
        fetchText: async () => {
          throw new Error("HTTP 404");
        },
      },
      "2026-12-15",
    );
    expect(result.status).toBe("fetch_failed");
    expect(curated.tiers?.[0].price[0].amount).toBe(18);
  });

  it("flags a page whose html changed and no longer prints the price", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      {
        fetchText: async () => "<p>Pricing moved to the app</p>",
        renderText: async () => "Pricing moved to the app",
      },
      "2026-12-15",
    );
    expect(result.status).toBe("literals_missing");
    expect(result.missing).toEqual(["$18/month"]);
  });

  it("falls through to the browser when the fetch itself fails", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      {
        fetchText: async () => {
          throw new Error("HTTP 403");
        },
        renderText: async () => "Pro $18/month",
      },
      "2026-12-15",
    );
    expect(result).toMatchObject({ status: "ok", method: "browser" });
    expect(result.error).toContain("HTTP 403");
  });

  it("reports the fetch and the browser failures when neither read works", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      {
        fetchText: async () => {
          throw new Error("HTTP 403");
        },
        renderText: async () => {
          throw new Error("net::ERR_TIMED_OUT");
        },
      },
      "2026-12-15",
    );
    expect(result.status).toBe("fetch_failed");
    expect(result.error).toContain("HTTP 403");
    expect(result.error).toContain("ERR_TIMED_OUT");
  });

  it("reads the price from the rendered page when the served html is empty", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      { fetchText: async () => "<div>Loading…</div>", renderText: async () => "Pro $18/month" },
      "2026-12-15",
    );
    expect(result).toMatchObject({ status: "ok", method: "browser" });
  });

  it("reports a quota that the docs page no longer prints", async () => {
    const result = await verifyPlanPage(
      "acme-coding-plan",
      curated,
      { fetchText: async (url) => (url.includes("pricing") ? "Pro $18/month" : "Plans and rates") },
      "2026-12-15",
      { "acme-coding-plan": "https://acme.dev/docs" },
    );
    expect(result.status).toBe("ok");
    expect(result.quotas).toMatchObject({ status: "unreadable", checked: 1 });
  });

  it("reads each privacy claim against its own policy page", async () => {
    const read: string[] = [];
    const twoPages: CuratedDoc = {
      ...curated,
      privacy: {
        policy_operator: "ACME",
        trains_on_data: {
          status: "declared",
          value: "no",
          snippet: "We do not train our models on any content you submit through the API at any point.",
          source_url: "https://acme.dev/privacy",
          verified_at: "2026-12-14",
        },
        zdr: {
          status: "declared",
          value: "conditional",
          snippet: "Enterprise customers may request zero data retention under a separate written agreement.",
          source_url: "https://acme.dev/dpa",
          verified_at: "2026-12-14",
        },
      },
    };
    const result = await verifyPlanPage(
      "acme-coding-plan",
      twoPages,
      {
        fetchText: async (url) => {
          read.push(url);
          return url.includes("pricing") ? "Pro $18/month" : "Policy text without the quoted paragraphs";
        },
      },
      "2026-12-15",
    );
    expect(read).toContain("https://acme.dev/privacy");
    expect(read).toContain("https://acme.dev/dpa");
    expect(result.privacy?.checked).toBe(2);
    expect(result.privacy?.status).toBe("unreadable");
  });

  it("reports a privacy paragraph that the policy page no longer quotes", async () => {
    const withPolicy: CuratedDoc = {
      ...curated,
      privacy: {
        policy_operator: "ACME",
        trains_on_data: {
          status: "declared",
          value: "no",
          snippet: "We do not train our models on any content you submit through the API.",
          source_url: "https://acme.dev/privacy",
          verified_at: "2026-12-14",
        },
        zdr: {
          status: "not_declared",
          snippet: "",
          source_url: "https://acme.dev/privacy",
          verified_at: "2026-12-14",
        },
      },
    };
    const result = await verifyPlanPage(
      "acme-coding-plan",
      withPolicy,
      {
        fetchText: async (url) =>
          url.includes("privacy") ? "Policy rewritten, see section 4" : "Pro $18/month",
      },
      "2026-12-15",
    );
    expect(result.status).toBe("ok");
    expect(result.privacy).toMatchObject({ status: "unreadable", checked: 1 });
  });

  it("checks every curated plan once", async () => {
    const checks = await verifySources(
      [curated, { plan_id: "no-source" }],
      { fetchText: async () => "$18/month" },
      "2026-12-15",
    );
    expect(checks.map((check) => check.status)).toEqual(["ok", "no_pricing_source"]);
  });
});

describe("diff", () => {
  it("names added, removed and changed models and join changes", () => {
    const before = catalog([model("a/b")], [plan({ served_model_ids: ["a/b"] })]);
    const after = catalog(
      [model("a/b", { limit: { context: 2 } }), model("a/c")],
      [plan({ served_model_ids: ["a/c"] })],
    );
    const diff = diffCatalogs(before, after);
    expect(diff.added).toEqual(["a/c"]);
    expect(diff.changed).toEqual([{ id: "a/b", fields: ["limit"] }]);
    expect(diff.joins).toEqual([{ plan: "acme-coding-plan", gained: ["a/c"], lost: ["a/b"] }]);
  });
});

interface FakeRow {
  id: number;
  status: "published" | "rejected";
  checksum: string;
  published_at: string;
  checked_at: string;
  error?: string;
  meta: string;
  payload: string;
  republished_at?: string | null;
}

function insertPublishedRow(
  db: { rows: FakeRow[]; nextId: number },
  values: unknown[],
  payloadIndex: number,
  republishedIndex: number,
) {
  const id = db.nextId++;
  db.rows.push({
    id,
    status: "published",
    checksum: values[0] as string,
    published_at: values[1] as string,
    checked_at: values[2] as string,
    meta: values[3] as string,
    payload: values[payloadIndex] as string,
    republished_at: (values[republishedIndex] as string | null) ?? null,
  });
  return { id };
}

class FakeD1 {
  rows: FakeRow[] = [];
  nextId = 1;
  /** Simulates the race: the pre-insert read misses a row another run just wrote. */
  bluffEmptyRead = false;

  prepare(sql: string) {
    const db = this;
    let values: unknown[] = [];
    const statement = {
      bind(...args: unknown[]) {
        values = args;
        return statement;
      },
      async first<T>(): Promise<T | null> {
        if (sql.includes("WHERE NOT EXISTS")) {
          // INSERT ... SELECT ... WHERE NOT EXISTS (published checksum = ?)
          if (db.rows.some((row) => row.status === "published" && row.checksum === values[0])) return null;
          return insertPublishedRow(db, values, 4, 5) as T;
        }
        if (sql.includes("ORDER BY id DESC LIMIT 1) = ?")) {
          const newest = db.rows.filter((row) => row.status === "published").sort((a, b) => b.id - a.id)[0];
          if (!newest || newest.checksum !== values[6]) return null;
          return insertPublishedRow(db, values, 4, 5) as T;
        }
        if (sql.includes("WHERE status = 'published'")) {
          if (db.bluffEmptyRead) {
            db.bluffEmptyRead = false;
            return null;
          }
          const published = db.rows.filter((row) => row.status === "published").sort((a, b) => b.id - a.id);
          return (published[0] as unknown as T) ?? null;
        }
        if (sql.includes("RETURNING id")) {
          return insertPublishedRow(db, values, 4, 5) as T;
        }
        return null;
      },
      async all<T>(): Promise<{ results: T[] }> {
        const published = db.rows.filter((row) => row.status === "published").sort((a, b) => b.id - a.id);
        return { results: published.slice(0, 2) as unknown as T[] };
      },
      async run() {
        if (sql.startsWith("DELETE FROM snapshots WHERE status")) {
          const status = values[0] as "published" | "rejected";
          const offset = Number(values[1] ?? 0);
          const ofStatus = db.rows.filter((row) => row.status === status).sort((a, b) => b.id - a.id);
          const threshold = ofStatus[offset]?.id;
          if (threshold !== undefined) {
            db.rows = db.rows.filter((row) => row.status !== status || row.id >= threshold);
          }
          return { success: true };
        }
        if (sql.includes("'rejected'")) {
          db.rows.push({
            id: db.nextId++,
            status: "rejected",
            checksum: values[0] as string,
            published_at: values[1] as string,
            checked_at: values[2] as string,
            error: values[3] as string,
            meta: values[4] as string,
            payload: values[5] as string,
          });
        } else if (sql.startsWith("UPDATE snapshots")) {
          const carriesRepublished = sql.includes("republished_at");
          const row = db.rows.find((r) => r.id === Number(carriesRepublished ? values[3] : values[2]));
          if (row) {
            row.checked_at = values[0] as string;
            row.meta = values[1] as string;
            if (carriesRepublished && values[2]) row.republished_at = values[2] as string;
          }
        }
        return { success: true };
      },
    };
    return statement;
  }
}

describe("snapshot publication", () => {
  const meta = {
    checked_at: "2026-12-15",
    sources: [],
    warnings: [],
    errors: [],
    coverage: {},
    join_report: { joined_by_slug: [], unresolved: [] },
    diff: { added: [], removed: [], changed: [], joins: [] },
  };

  it("publishes a valid catalog and keeps it when the next run is identical", async () => {
    const db = new FakeD1();
    const first = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    expect(first.status).toBe("published");

    const second = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    expect(second.status).toBe("unchanged");
    expect(db.rows.filter((row) => row.status === "published")).toHaveLength(1);

    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.checksum).toBe(await sha256Hex(JSON.stringify(catalog([model("a/b")]))));
  });

  it("records a rejected run and leaves the last valid snapshot live", async () => {
    const db = new FakeD1();
    await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    const rejected = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([]),
      meta,
      errors: ["completeness: models fell from 148 to 3; keeping the last snapshot"],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    expect(rejected.status).toBe("rejected");
    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.payload.models).toHaveLength(1);
    expect(db.rows.filter((row) => row.status === "rejected")).toHaveLength(1);
  });

  it("turns a lost insert race into an unchanged result", async () => {
    const db = new FakeD1();
    await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    db.bluffEmptyRead = true;
    const raced = await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/b")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    expect(raced.status).toBe("unchanged");
    expect(db.rows.filter((row) => row.status === "published")).toHaveLength(1);
  });

  it("republishes content that appeared earlier in history (A, B, A) without mutating dates", async () => {
    const db = new FakeD1();
    const a = catalog([model("a/first")]);
    const b = catalog([model("a/second")]);
    for (const [index, payload] of [a, b, a].entries()) {
      const result = await publishSnapshot(db as unknown as D1Database, {
        catalog: structuredClone(payload),
        meta,
        errors: [],
        now: new Date(`2026-12-15T0${index}:00:00Z`),
      });
      expect(result.status).toBe("published");
    }
    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.payload.models.map((entry) => entry.id)).toEqual(["a/first"]);
    expect(current?.payload.generated_at).toBe(a.generated_at);
    expect(db.rows.filter((row) => row.status === "published")).toHaveLength(3);
  });

  it("survives the publish, publish, revert, collect cycle without an error", async () => {
    const db = new FakeD1();
    const a = catalog([model("a/first")]);
    const b = catalog([model("a/second")]);
    await publishSnapshot(db as unknown as D1Database, {
      catalog: a,
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    await publishSnapshot(db as unknown as D1Database, {
      catalog: b,
      meta,
      errors: [],
      now: new Date("2026-12-15T01:00:00Z"),
    });
    const reverted = await revertSnapshot(db as unknown as D1Database, new Date("2026-12-15T02:00:00Z"));
    expect(reverted.status).toBe("reverted");

    const collected = await publishSnapshot(db as unknown as D1Database, {
      catalog: structuredClone(a),
      meta,
      errors: [],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    // The revert republished A, so the collector finds A already live and does
    // not write a fourth row; what matters is that it never errors.
    expect(collected.status).toBe("unchanged");
    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.payload.models.map((entry) => entry.id)).toEqual(["a/first"]);
  });

  it("keeps the previous publication as a rollback target after many rejected runs", async () => {
    const db = new FakeD1();
    await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/first")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T00:00:00Z"),
    });
    for (let i = 0; i < 45; i += 1) {
      await publishSnapshot(db as unknown as D1Database, {
        catalog: catalog([]),
        meta,
        errors: [`rejected ${i}`],
        now: new Date("2026-12-15T00:00:00Z"),
      });
    }
    await publishSnapshot(db as unknown as D1Database, {
      catalog: catalog([model("a/second")]),
      meta,
      errors: [],
      now: new Date("2026-12-15T06:00:00Z"),
    });
    const reverted = await revertSnapshot(db as unknown as D1Database, new Date("2026-12-15T07:00:00Z"));
    expect(reverted.status).toBe("reverted");
    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.payload.models.map((entry) => entry.id)).toEqual(["a/first"]);
  });

  it("reverts to the previous snapshot by publishing it again", async () => {
    const db = new FakeD1();
    const first = catalog([model("a/first")]);
    const second = catalog([model("a/second")]);
    for (const [index, payload] of [first, second].entries()) {
      await publishSnapshot(db as unknown as D1Database, {
        catalog: payload,
        meta,
        errors: [],
        now: new Date(`2026-12-15T0${index}:00:00Z`),
      });
    }
    const reverted = await revertSnapshot(db as unknown as D1Database, new Date("2026-12-15T06:00:00Z"));
    expect(reverted.status).toBe("reverted");
    const current = await readCurrentSnapshot(db as unknown as D1Database);
    expect(current?.payload.models.map((entry) => entry.id)).toEqual(["a/first"]);
    expect(current?.payload.generated_at).toBe(first.generated_at);
    expect(current?.meta.checked_at).toBe("2026-12-15");
    expect(current?.meta.republished_from?.id).toBe(1);
    expect(db.rows[(current?.id ?? 0) - 1]?.republished_at).toBe("2026-12-15T06:00:00.000Z");
    expect(db.rows.filter((row) => row.status === "published")).toHaveLength(3);

    const again = await revertSnapshot(db as unknown as D1Database, new Date("2026-12-15T07:00:00Z"));
    expect(again.status).toBe("reverted");
    const alternated = await readCurrentSnapshot(db as unknown as D1Database);
    expect(alternated?.payload.models.map((entry) => entry.id)).toEqual(["a/second"]);
  });

  it("records the republication day when a revert lands on the catalog that is already live", async () => {
    const db = new FakeD1();
    const live = catalog([model("a/first")]);
    await publishSnapshot(db as unknown as D1Database, {
      catalog: live,
      meta,
      errors: [],
      now: new Date("2026-12-15T01:00:00Z"),
    });

    const repeated = await publishSnapshot(db as unknown as D1Database, {
      catalog: live,
      meta,
      errors: [],
      now: new Date("2026-12-15T06:00:00Z"),
      republishedAt: "2026-12-15T06:00:00.000Z",
    });

    expect(repeated.status).toBe("unchanged");
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].republished_at).toBe("2026-12-15T06:00:00.000Z");
  });

  it("writes nothing when the two newest publications already hold the same catalog", async () => {
    const db = new FakeD1();
    const payload = JSON.stringify(catalog([model("a/repeated")]));
    for (const [index, id] of [1, 2].entries()) {
      db.rows.push({
        id,
        status: "published",
        checksum: `checksum-${id}`,
        published_at: `2026-12-15T0${index}:00:00.000Z`,
        checked_at: "2026-12-15",
        meta: JSON.stringify(meta),
        payload,
        republished_at: null,
      });
      db.nextId = id + 1;
    }
    const before = JSON.stringify(db.rows);

    const reverted = await revertSnapshot(db as unknown as D1Database, new Date("2026-12-15T06:00:00Z"));

    expect(reverted).toEqual({ status: "nothing" });
    expect(JSON.stringify(db.rows)).toBe(before);
  });

  it("writes nothing when a revert has nothing older to publish", async () => {
    const db = new FakeD1();
    const live = catalog([model("a/only")]);
    await publishSnapshot(db as unknown as D1Database, {
      catalog: live,
      meta,
      errors: [],
      now: new Date("2026-12-15T01:00:00Z"),
    });
    const before = JSON.stringify(db.rows);

    const reverted = await revertSnapshot(db as unknown as D1Database, new Date("2026-12-15T06:00:00Z"));

    expect(reverted).toEqual({ status: "nothing" });
    expect(JSON.stringify(db.rows)).toBe(before);
  });

  it("records a run that never reached a catalog", async () => {
    const db = new FakeD1();
    await recordRejectedRun(db as unknown as D1Database, {
      checked_at: "2026-12-15",
      error: "models.dev HTTP 503",
      now: new Date(),
    });
    expect(db.rows[0]).toMatchObject({ status: "rejected", error: "models.dev HTTP 503" });
  });
});

describe("parity with scripts/extract.mjs", () => {
  it("builds the same catalog, coverage and join report from the same inputs", () => {
    const root = resolve(__dirname, "../..");
    const fixture = join(root, "worker/refresh/fixtures/models.dev.subset.json");
    const sandbox = mkdtempSync(join(tmpdir(), "modelpages-parity-"));
    try {
      for (const dir of ["scripts", "raw", "data"]) mkdirSync(join(sandbox, dir), { recursive: true });
      cpSync(join(root, "scripts/extract.mjs"), join(sandbox, "scripts/extract.mjs"));
      cpSync(join(root, "registry"), join(sandbox, "registry"), { recursive: true });
      cpSync(join(root, "curated"), join(sandbox, "curated"), { recursive: true });
      cpSync(fixture, join(sandbox, "raw/models.dev.api.json"));

      // The registry covers the whole catalog; the fixture is a subset, so the
      // sandbox gets the entries its dump can carry and both builders see the same list.
      const dump = JSON.parse(readFileSync(fixture, "utf8")) as RawDump;
      const fixtureIds = new Set(
        Object.values(dump)
          .flatMap((provider) => Object.values(provider.models ?? {}))
          .map((m) => m.canonical_model_id)
          .filter((id): id is string => Boolean(id)),
      );
      // The editorial registries cover the whole catalog too: each sandbox copy keeps
      // the entries the fixture's dump can carry, so a correction to a model the
      // subset lacks does not fail the script for a catalog it was never given.
      for (const file of ["lifecycle.json", "names.json", "weights.json", "specs.json"]) {
        const registryCopy = JSON.parse(readFileSync(join(root, "registry", file), "utf8"));
        const inFixture = registryCopy.models.filter((entry: { id: string }) => fixtureIds.has(entry.id));
        writeFileSync(join(sandbox, "registry", file), `${JSON.stringify({ models: inFixture })}\n`);
      }
      // registry/models.json adds a model instead of correcting one, so it needs no
      // fixture filter: both builders carry the record and the comparison below
      // covers the injection.
      const labModelsFile = JSON.parse(readFileSync(join(root, "registry/models.json"), "utf8"));
      writeFileSync(join(sandbox, "registry/models.json"), JSON.stringify(labModelsFile));

      const run = spawnSync(
        process.execPath,
        [join(sandbox, "scripts/extract.mjs"), "--verified-at", "2026-12-14"],
        { cwd: sandbox, encoding: "utf8" },
      );
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);

      const fromScript = JSON.parse(readFileSync(join(sandbox, "data/catalog.json"), "utf8"));
      const coverage = JSON.parse(readFileSync(join(sandbox, "data/coverage.json"), "utf8"));
      const joinReport = JSON.parse(readFileSync(join(sandbox, "data/join-report.json"), "utf8"));

      const registryFile = JSON.parse(readFileSync(join(root, "registry/plans.json"), "utf8"));
      const weightsFile = JSON.parse(readFileSync(join(root, "registry/weights.json"), "utf8"));
      const namesFile = JSON.parse(readFileSync(join(root, "registry/names.json"), "utf8"));
      const specsFile = JSON.parse(readFileSync(join(root, "registry/specs.json"), "utf8"));
      const lifecycleFile = JSON.parse(readFileSync(join(root, "registry/lifecycle.json"), "utf8"));
      const curatedList = readdirSync(join(root, "curated"))
        .filter((file) => file.endsWith(".json"))
        .map((file) => JSON.parse(readFileSync(join(root, "curated", file), "utf8")));
      const fromWorker = buildCatalog({
        dump,
        registry: registryFile.plans,
        curated: curatedList,
        weights: weightsFile.models,
        names: namesFile.models,
        specs: specsFile.models,
        lifecycle: lifecycleFile.models,
        models: labModelsFile.models,
        today: "2026-12-14",
        dumpSha: "fixture",
      });

      // Dates are compared, not masked: the two builders must agree on the day they
      // claim to have read, so a fixed date in one of them fails here.
      const stable = (entry: Catalog) =>
        JSON.stringify({
          ...entry,
          sources: entry.sources.map((source) => ({ ...source, sha256: null })),
        });
      expect(stable(fromWorker.catalog)).toBe(stable(fromScript));
      // The dump maps three ids to this canonical; both builders print the name
      // registry/names.json carries, not the retired id the picker read first.
      const flash = (entry: Catalog) =>
        entry.models.find((m) => m.id === "deepseek/deepseek-v4.1-flash-1214");
      expect(flash(fromScript)?.name).toBe("DeepSeek V4.1 Flash 1214");
      expect(flash(fromWorker.catalog)?.name).toBe("DeepSeek V4.1 Flash 1214");
      // registry/lifecycle.json has to land the same way on both copies of the
      // pipeline, with the notice and the date the lab published.
      const ending = (entry: Catalog) => entry.models.find((m) => m.id === "alibaba/qwen3.5-plus")?.lifecycle;
      expect(ending(fromScript)).toMatchObject({
        status: "deprecated",
        ends_on: "2027-01-19",
        source: {
          url: "https://help.aliyun.com/zh/model-studio/model-depreciation",
          verified_at: "2026-12-15",
        },
      });
      expect(ending(fromWorker.catalog)).toEqual(ending(fromScript));
      const retired = (entry: Catalog) =>
        entry.models.find((m) => m.id === "minimax/MiniMax-M2.5")?.lifecycle;
      expect(retired(fromScript)).toMatchObject({ status: "retired", ends_on: "2026-11-18" });
      expect(retired(fromWorker.catalog)).toEqual(retired(fromScript));
      const active = (entry: Catalog) =>
        entry.models.find((m) => m.id === "deepseek/deepseek-v4-pro")?.lifecycle;
      expect(active(fromScript)).toBeUndefined();
      expect(active(fromWorker.catalog)).toBeUndefined();
      expect(fromWorker.coverage).toEqual(coverage);
      expect(fromWorker.joinReport).toEqual(joinReport);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  }, 60_000);

  it("keeps the injected releases when the dump carries their ids in both builders", () => {
    const root = resolve(__dirname, "../..");
    const ids = ["nvidia/nemotron-labs-cascade-3-30b-a3b", "generalreasoning/relic-y2k-20b-chat"];
    const readDoc = (file: string) => JSON.parse(readFileSync(join(root, file), "utf8"));
    const injectedDoc = readDoc("registry/models.json");
    const weightsDoc = readDoc("registry/weights.json");
    const specsDoc = readDoc("registry/specs.json");
    const keep = (entry: { id: string }) => ids.includes(entry.id);
    const injected = injectedDoc.models.filter(keep);
    const weights = weightsDoc.models.filter(keep);
    const specs = specsDoc.models.filter(keep);

    // One model arrives with a canonical id and one as a raw id without it: both
    // admission routes must keep the editorial record alive once the dump carries it.
    const tinyDump: RawDump = {
      nvidia: {
        name: "NVIDIA",
        models: {
          cascade: {
            id: "nemotron-labs-cascade-3-30b-a3b",
            name: "Nemotron-Labs Cascade-3-30B-A3B",
            canonical_model_id: "nvidia/nemotron-labs-cascade-3-30b-a3b",
            limit: { context: 1_048_576 },
            modalities: { input: ["text"], output: ["text"] },
            open_weights: true,
            release_date: "2026-12-18",
          },
        },
      },
      generalreasoning: {
        name: "General Reasoning",
        models: {
          relic: {
            id: "generalreasoning/relic-y2k-20b-chat",
            name: "Relic-Y2K-20B-Chat",
            limit: { context: 131_072 },
            modalities: { input: ["text"], output: ["text"] },
            open_weights: true,
            release_date: "2026-12-17",
          },
        },
      },
    };

    const sandbox = mkdtempSync(join(tmpdir(), "modelpages-injected-"));
    try {
      for (const dir of ["scripts", "raw", "data", "registry", "curated"]) {
        mkdirSync(join(sandbox, dir), { recursive: true });
      }
      cpSync(join(root, "scripts/extract.mjs"), join(sandbox, "scripts/extract.mjs"));
      writeFileSync(join(sandbox, "raw/models.dev.api.json"), JSON.stringify(tinyDump));
      writeFileSync(
        join(sandbox, "registry/plans.json"),
        JSON.stringify({ ...readDoc("registry/plans.json"), plans: [] }),
      );
      writeFileSync(
        join(sandbox, "registry/models.json"),
        JSON.stringify({ ...injectedDoc, models: injected }),
      );
      writeFileSync(
        join(sandbox, "registry/weights.json"),
        JSON.stringify({ ...weightsDoc, models: weights }),
      );
      writeFileSync(join(sandbox, "registry/specs.json"), JSON.stringify({ ...specsDoc, models: specs }));
      for (const file of ["names.json", "lifecycle.json"]) {
        writeFileSync(
          join(sandbox, "registry", file),
          JSON.stringify({ ...readDoc(`registry/${file}`), models: [] }),
        );
      }

      const run = spawnSync(
        process.execPath,
        [join(sandbox, "scripts/extract.mjs"), "--verified-at", "2026-12-22"],
        { cwd: sandbox, encoding: "utf8" },
      );
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);

      const fromScript = JSON.parse(readFileSync(join(sandbox, "data/catalog.json"), "utf8")) as Catalog;
      const fromWorker = buildCatalog({
        dump: tinyDump,
        registry: [],
        curated: [],
        weights,
        specs,
        models: injected,
        today: "2026-12-22",
        dumpSha: "fixture",
      }).catalog;

      for (const [route, built] of [
        ["script", fromScript],
        ["worker", fromWorker],
      ] as const) {
        expect(built.models.map((m) => m.id).sort(), route).toEqual([...ids].sort());
        for (const id of ids) {
          const spec = specs.find((s: { id: string }) => s.id === id);
          expect(built.models.find((m) => m.id === id)?.specs_source.url, `${route}: ${id}`).toBe(
            spec.source_url,
          );
        }
      }
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});

describe("price literal boundaries", () => {
  it("does not accept a recorded price as the start of a larger amount", () => {
    expect(literalPresent("Step Plan from $290/month", "$29")).toBe(false);
    expect(findMissing("Step Plan from $290/month", ["$29"])).toEqual(["$29"]);
    expect(literalPresent("Step Plan from $29/month", "$29")).toBe(true);
    expect(literalPresent("Quota of 11,000 requests", "1,000")).toBe(false);
    expect(literalPresent("Quota of 1,000 requests", "1,000")).toBe(true);
    expect(literalPresent("Pro at $19.90/month", "$19")).toBe(false);
    expect(literalPresent("Step at $1,600 a month", "$1")).toBe(false);
    expect(literalPresent("Step at $1,600 a month", "$1,600")).toBe(true);
    expect(literalPresent("Lite $20, 3 seats included", "$20")).toBe(true);
    expect(literalPresent("Prices from $20. 2025 edition", "$20")).toBe(true);
    expect(literalPresent("Lite $ 50 /Month(s)", "$50/month(s)")).toBe(true);
    expect(
      literalPresent(
        "models, products, and services, where permitted",
        "models, products, and services, where permitted",
      ),
    ).toBe(true);
    expect(literalPresent("See section 3. 2025 edition, page 4.", "section 3. 2025 edition")).toBe(true);
  });
});

describe("plans without prices", () => {
  it("does not claim a price check when the record carries no price string", async () => {
    const silent: CuratedDoc = { ...curated, tiers: [] };
    const result = await verifyPlanPage(
      "acme-coding-plan",
      silent,
      { fetchText: async () => "Pro plan" },
      "2026-12-15",
    );
    expect(result.status).toBe("not_checked");
    expect(result.literals).toBe(0);
  });
});
