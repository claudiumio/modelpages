import { describe, expect, it } from "vitest";
import { bentoKind, bentoWeight, layoutBento, parseBentoVariant } from "./bento";
import { buildView, bundledCatalog } from "./catalog";

const view = buildView(bundledCatalog);
const offers = (id: string) => view.offersForModel(id);
const plan = (id: string) => {
  const found = bundledCatalog.plans.find((p) => p.id === id);
  if (!found) throw new Error(`plan ${id} is missing from the catalog`);
  return found;
};

describe("bento variant parsing", () => {
  it("defaults to feature for missing or unknown values", () => {
    expect(parseBentoVariant(null)).toBe("feature");
    expect(parseBentoVariant(undefined)).toBe("feature");
    expect(parseBentoVariant("")).toBe("feature");
    expect(parseBentoVariant("feature")).toBe("feature");
    expect(parseBentoVariant("list")).toBe("feature");
    expect(parseBentoVariant("mosaic")).toBe("mosaic");
    expect(parseBentoVariant(" MOSAIC ")).toBe("mosaic");
  });
});

describe("bento tile sizing", () => {
  it("ranks a five-tier plan above a one-tier plan and both above a pending one", () => {
    const command = plan("commandcode");
    const nano = plan("nano-gpt");
    const pending = plan("scnet-token-plan");

    expect(command.tiers).toHaveLength(5);
    expect(nano.tiers).toHaveLength(1);
    expect(command.collection_status).toBe("verified");
    expect(pending.collection_status).toBe("pending");

    expect(bentoWeight(command)).toBeGreaterThan(bentoWeight(nano));
    expect(bentoWeight(nano)).toBeGreaterThan(bentoWeight(pending));
    expect(bentoKind(command, 15)).toBe("xl");
    expect(bentoKind(nano, 15)).toBe("medium");
    expect(bentoKind(pending, 15)).toBe("compact");
  });

  it("gives a lone offer a solo tile, verified or pending", () => {
    expect(bentoKind(plan("nano-gpt"), 1)).toBe("solo");
    expect(bentoKind(plan("alibaba-token-plan-cn"), 1)).toBe("solo");
    expect(bentoKind(plan("commandcode"), 0)).toBe("solo");
  });

  it("widens a one-tier verified plan only when its own content is heavy", () => {
    expect(bentoKind(plan("cline-pass"), 15)).toBe("medium");
    expect(bentoKind(plan("alibaba-coding-plan"), 2)).toBe("wide");
    expect(bentoKind(plan("tencent-coding-plan"), 15)).toBe("wide");
  });
});

describe("bento layout", () => {
  it("keeps the empty state when no plan serves the model", () => {
    const layout = layoutBento(offers("meta/muse-glimmer-1.5-30b"));
    expect(layout.empty).toBe(true);
    expect(layout.tiles).toEqual([]);
  });

  it("places a single offer in the full-width solo tile", () => {
    const single = offers("alibaba/qwen3-14b");
    expect(single).toHaveLength(1);
    const layout = layoutBento(single);
    expect(layout.empty).toBe(false);
    expect(layout.tiles.map((t) => [t.plan.id, t.kind, t.pending])).toEqual([["nano-gpt", "solo", false]]);

    const pendingOnly = layoutBento(offers("amazon/ergo-1.0"));
    expect(pendingOnly.tiles.map((t) => [t.kind, t.pending])).toEqual([["solo", true]]);
  });

  it("balances two to four offers with the richest plan leading", () => {
    const four = layoutBento(offers("alibaba/qwen3.8-27b"));
    expect(four.tiles.map((t) => [t.plan.id, t.kind, t.featured])).toEqual([
      ["commandcode", "wide", true],
      ["synthetic", "wide", false],
      ["venice", "wide", false],
      ["nano-gpt", "wide", false],
    ]);

    const two = layoutBento(offers("alibaba/qwen3.5-plus"));
    expect(two.tiles.map((t) => [t.plan.id, t.kind, t.featured])).toEqual([
      ["alibaba-coding-plan-cn", "xl", true],
      ["alibaba-coding-plan", "xl", false],
    ]);

    const mixed = layoutBento(offers("deepseek/deepseek-v4-flash"));
    expect(mixed.tiles.map((t) => [t.plan.id, t.kind, t.featured])).toEqual([
      ["commandcode", "xl", true],
      ["nano-gpt", "wide", false],
      ["scnet-token-plan", "compact", false],
    ]);
  });

  it("packs many offers by weight, keeping every pending plan compact at the end", () => {
    const many = layoutBento(offers("zhipuai/glm-5.3"));
    expect(many.tiles).toHaveLength(15);
    expect(new Set(many.tiles.map((t) => t.plan.id)).size).toBe(15);
    expect(many.tiles[0].plan.id).toBe("commandcode");
    expect(many.tiles[0].kind).toBe("xl");
    expect(many.tiles[0].featured).toBe(true);
    expect(many.tiles.find((t) => t.plan.id === "alibaba-token-plan")?.kind).toBe("xl");
    expect(many.tiles.find((t) => t.plan.id === "opencode-go")?.kind).toBe("xl");
    expect(many.tiles.find((t) => t.plan.id === "nano-gpt")?.kind).toBe("medium");
    expect(many.tiles.find((t) => t.plan.id === "scnet-token-plan")?.kind).toBe("compact");

    const firstPending = many.tiles.findIndex((t) => t.pending);
    expect(firstPending).toBe(11);
    expect(many.tiles.slice(firstPending).every((t) => t.kind === "compact")).toBe(true);
  });

  it("makes the mosaic variant even half-width tiles in the same weight order", () => {
    const plans = offers("zhipuai/glm-5.3");
    const feature = layoutBento(plans);
    const mosaic = layoutBento(plans, "mosaic");
    expect(mosaic.variant).toBe("mosaic");
    expect(mosaic.tiles.map((t) => t.plan.id)).toEqual(feature.tiles.map((t) => t.plan.id));
    expect(mosaic.tiles[0].kind).toBe("wide");
    expect(mosaic.tiles.filter((t) => t.featured)).toHaveLength(0);
    expect(mosaic.tiles.filter((t) => t.kind === "wide")).toHaveLength(11);
    expect(mosaic.tiles.filter((t) => t.kind === "compact")).toHaveLength(4);
  });

  it("is deterministic and falls back to feature on an invented variant", () => {
    const plans = offers("deepseek/deepseek-v4.1-flash-1214");
    expect(layoutBento(plans)).toEqual(layoutBento(plans));
    expect(layoutBento(plans, "list").variant).toBe("feature");
  });
});
