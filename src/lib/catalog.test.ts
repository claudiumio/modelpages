import { describe, expect, it } from "vitest";
import type { Catalog } from "../../schema/model";
import { buildFacets, buildView, catalog, entries, offersForModel, summary } from "./catalog";

describe("catalog", () => {
  it("keeps every model the spike published", () => {
    expect(summary.models).toBe(220);
    expect(summary.open + summary.closed).toBe(summary.models);
    expect(summary.plans).toBe(30);
    expect(summary.verified).toBe(26);
    expect(summary.withPlan).toBe(121);
    expect(summary.activeWithPlan).toBe(85);
  });

  it("counts the directory over the models still in service", () => {
    expect(summary.deprecated).toBe(58);
    expect(summary.active).toBe(162);
    expect(summary.activeWithPlan).toBe(entries.filter((e) => !e.lifecycle && e.plans > 0).length);
  });

  it("lists the open-weight releases from the 17-22 December sweep", () => {
    const ids = [
      "mistral/mistral-5-flash",
      "mistral/mistral-5-nano",
      "prime-intellect/intellect-4",
      "perplexity/hydra-1-flash",
      "nvidia/nemotron-labs-cascade-3-30b-a3b",
      "generalreasoning/relic-y2k-20b-chat",
    ];
    for (const id of ids) {
      const entry = entries.find((e) => e.slug === id);
      expect(entry, id).toBeDefined();
      expect(entry?.weights, id).toBe("open");
    }

    expect(entries.find((e) => e.slug === "mistral/mistral-5-flash")?.plans).toBe(2);
    expect(entries.find((e) => e.slug === "mistral/mistral-5-nano")?.plans).toBe(2);
    expect(entries.find((e) => e.slug === "prime-intellect/intellect-4")?.plans).toBe(1);
    for (const id of [
      "perplexity/hydra-1-flash",
      "nvidia/nemotron-labs-cascade-3-30b-a3b",
      "generalreasoning/relic-y2k-20b-chat",
    ]) {
      expect(entries.find((e) => e.slug === id)?.plans, id).toBe(0);
    }

    const flash = catalog.models.find((m) => m.id === "mistral/mistral-5-flash");
    expect(flash).toMatchObject({ lab: "Mistral AI", limit: { context: 1_048_576 } });
    expect(flash?.limit?.output).toBeUndefined();
    expect(catalog.models.find((m) => m.id === "mistral/mistral-5-nano")).toMatchObject({
      lab: "Mistral AI",
      limit: { context: 1_048_576 },
    });
    expect(catalog.models.find((m) => m.id === "prime-intellect/intellect-4")).toMatchObject({
      lab: "Prime Intellect",
      limit: { context: 1_048_576 },
    });
    expect(catalog.models.find((m) => m.id === "perplexity/hydra-1-flash")).toMatchObject({
      lab: "Perplexity",
      limit: { context: 1_048_576, output: 32_768 },
    });

    const deepseek = catalog.models.find((m) => m.id === "deepseek/deepseek-v4.1-flash-1214");
    expect(deepseek?.specs_source?.note).toContain("no separate Eco checkpoint");
    expect(catalog.models.map((m) => m.id)).not.toContain("deepseek/deepseek-v4.1-flash-eco");
    expect(catalog.models.map((m) => m.id)).not.toContain("deepseek/deepseek-v4-1-flash-economy-261214");
  });

  it("lists the releases from the 22-26 December sweep", () => {
    const ids = [
      "moonshotai/kimi-k3.2-flash",
      "tencent/hy4.1-flash",
      "inclusionai/ling-3.3-flash",
      "bytedance-seed/seed-2.2-turbo",
      "bytedance-seed/coze-2.2-turbo",
      "nvidia/nemotron-labs-dory2.0-4b",
      "zyphra/zonos3-small",
    ];
    for (const id of ids) {
      expect(
        entries.find((e) => e.slug === id),
        id,
      ).toBeDefined();
    }

    const kimi = entries.find((e) => e.slug === "moonshotai/kimi-k3.2-flash");
    expect(kimi?.weights).toBe("closed");
    expect(kimi?.plans).toBe(6);
    expect(kimi?.ctx).toBe(1_048_576);

    const hy4 = entries.find((e) => e.slug === "tencent/hy4.1-flash");
    expect(hy4?.name).toBe("Hy4.1 Flash");
    expect(hy4?.weights).toBe("open");
    expect(hy4?.plans).toBe(4);

    const ling = entries.find((e) => e.slug === "inclusionai/ling-3.3-flash");
    expect(ling?.weights).toBe("open");
    expect(ling?.plans).toBe(0);
    expect(ling?.ctx).toBe(1_048_576);
    expect(ling?.inf).toEqual(["text", "image", "video"]);

    for (const id of ["bytedance-seed/seed-2.2-turbo", "bytedance-seed/coze-2.2-turbo"]) {
      expect(entries.find((e) => e.slug === id)?.plans, id).toBe(1);
    }

    expect(catalog.models.find((m) => m.id === "nvidia/nemotron-labs-dory2.0-4b")).toMatchObject({
      lab: "NVIDIA",
      weights: "open",
      limit: { context: 262_144 },
    });
    expect(catalog.models.find((m) => m.id === "zyphra/zonos3-small")).toMatchObject({
      lab: "Zyphra",
      kind: "audio_model",
      weights: "open",
    });
    expect(catalog.models.find((m) => m.id === "zhipuai/glm-5.4")?.weights).toBe("open");
    expect(entries.find((e) => e.slug === "alibaba/qwen-image")?.lifecycle).toEqual({
      status: "retired",
      endsOn: "2026-10-10",
      origin: "inferred",
    });
  });

  it("carries the lab's lifecycle with its notice on the entry", () => {
    const plus = entries.find((e) => e.slug === "alibaba/qwen3.5-plus");
    expect(plus?.lifecycle).toEqual({ status: "deprecated", endsOn: "2027-01-19", origin: "inferred" });
    expect(entries.find((e) => e.slug === "alibaba/qwen3-32b")?.lifecycle).toEqual({
      status: "retired",
      endsOn: "2026-10-10",
      origin: "inferred",
    });
    expect(entries.find((e) => e.slug === "minimax/MiniMax-M3.1-Flash-Preview")?.lifecycle).toEqual({
      status: "deprecated",
      endsOn: null,
      origin: "inferred",
    });
    expect(entries.find((e) => e.slug === "deepseek/deepseek-v4-pro")?.lifecycle).toBeNull();
  });

  it("derives a directory entry for a model with several subscriptions", () => {
    const glm = entries.find((e) => e.slug === "zhipuai/glm-5.3");
    expect(glm).toBeDefined();
    expect(glm).toMatchObject({
      name: "GLM-5.3",
      lab: "Zhipu AI",
      weights: "open",
      ctx: 1_048_576,
      plans: 15,
      verified: 13,
    });
    expect(glm?.inf).toContain("text");
    expect(glm?.out).toEqual(["text"]);
  });

  it("prints only literal price strings, from verified plans, in tier order", () => {
    const glm = entries.find((e) => e.slug === "zhipuai/glm-5.3");
    expect(glm?.prices.slice(0, 3)).toEqual([
      "$6/month",
      "Limited-time new-user price $3/month",
      "$10/month",
    ]);
  });

  it("lists a plan under every model it serves, international plans first", () => {
    const offers = offersForModel("zhipuai/glm-5.4");
    expect(offers.length).toBeGreaterThan(4);
    expect(offers.some((p) => p.id === "zai-coding-plan")).toBe(true);
    const firstCn = offers.findIndex((p) => p.market === "cn");
    expect(firstCn).toBeGreaterThan(0);
    expect(offers.slice(firstCn).every((p) => p.market === "cn")).toBe(true);
  });

  it("applies a per-model privacy override to that model's offer facet", () => {
    const claim = (value: "yes" | "no") => ({
      status: "declared",
      value,
      snippet: "",
      source_url: "https://example.com/policy",
      verified_at: "2026-01-01",
    });
    const model = (id: string, name: string) => ({
      id,
      name,
      lab: "Lab",
      kind: "llm",
      weights: "open",
      modalities: { input: ["text"], output: ["text"] },
      capabilities: { reasoning: false, tool_call: false, attachment: false },
    });
    const fixture = {
      generated_at: "2026-01-01T00:00:00Z",
      models: [model("lab/override", "Override"), model("lab/plain", "Plain")],
      plans: [
        {
          id: "plan",
          name: "Plan",
          operator: "Operator",
          market: "intl",
          plan_type: "coding_plan",
          collection_status: "verified",
          tiers: [{ name: "Tier", price: [{ as_published: "$1/month" }] }],
          served_model_ids: ["lab/override", "lab/plain"],
          privacy: { trains_on_data: claim("no") },
          privacy_overrides: [{ model_id: "lab/override", trains_on_data: claim("yes") }],
        },
      ],
    } as unknown as Catalog;

    const view = buildView(fixture);
    const offers = (slug: string) => view.entries.find((e) => e.slug === slug)?.offers;
    expect(offers("lab/override")).toEqual([
      { market: "intl", type: "coding_plan", privacy: "declared", priced: true },
    ]);
    expect(offers("lab/plain")).toEqual([
      { market: "intl", type: "coding_plan", privacy: null, priced: true },
    ]);
  });

  it("counts facets over the models still in service", () => {
    const active = entries.filter((e) => !e.lifecycle);
    const facets = buildFacets(active);
    expect(facets.labs[0][1]).toBeGreaterThanOrEqual(facets.labs[1][1]);
    expect(facets.ctx[0][1]).toBe(summary.ctx(1_000_000));
    expect(facets.priced).toBe(active.filter((e) => e.prices.length > 0).length);
  });
});
