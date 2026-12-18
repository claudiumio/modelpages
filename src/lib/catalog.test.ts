import { describe, expect, it } from "vitest";
import { buildFacets, entries, offersForModel, summary } from "./catalog";

describe("catalog", () => {
  it("keeps every model the spike published", () => {
    expect(summary.models).toBe(197);
    expect(summary.open + summary.closed).toBe(summary.models);
    expect(summary.plans).toBe(29);
    expect(summary.verified).toBe(22);
    expect(summary.withPlan).toBe(112);
    expect(summary.activeWithPlan).toBe(77);
  });

  it("counts the directory over the models still in service", () => {
    expect(summary.deprecated).toBe(53);
    expect(summary.active).toBe(144);
    expect(summary.activeWithPlan).toBe(entries.filter((e) => !e.lifecycle && e.plans > 0).length);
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
      verified: 11,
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

  it("counts facets over the models still in service", () => {
    const active = entries.filter((e) => !e.lifecycle);
    const facets = buildFacets(active);
    expect(facets.labs[0][1]).toBeGreaterThanOrEqual(facets.labs[1][1]);
    expect(facets.ctx[0][1]).toBe(summary.ctx(1_000_000));
    expect(facets.priced).toBe(active.filter((e) => e.prices.length > 0).length);
  });
});
