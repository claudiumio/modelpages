import { describe, expect, it } from "vitest";
import type { Plan } from "../../schema/model";
import { type CompactTile, compactWeight, layoutBentoCompact } from "./bento";
import { buildView, bundledCatalog } from "./catalog";

const view = buildView(bundledCatalog);
const offers = (id: string) => view.offersForModel(id);
const plan = (id: string) => {
  const found = bundledCatalog.plans.find((p) => p.id === id);
  if (!found) throw new Error(`plan ${id} is missing from the catalog`);
  return found;
};

const makePlan = (
  id: string,
  shape: { tiers: number; quotas?: number; clients?: number; restrictions?: number; prices?: number },
): Plan =>
  ({
    id,
    name: id,
    operator: id,
    plan_type: "token_plan",
    market: "intl",
    official_url: "https://example.com",
    audience: "individual",
    tiers: Array.from({ length: shape.tiers }, (_, index) => ({
      name: `Tier ${index + 1}`,
      price: Array.from({ length: shape.prices ?? 1 }, (_, p) => ({
        amount: p + 1,
        currency: "USD",
        period: "month" as const,
        as_published: `$${p + 1}/month`,
      })),
      quotas: Array.from({ length: shape.quotas ?? 0 }, () => ({
        window: "month" as const,
        limit_raw: "1",
        unit: "requests" as const,
      })),
      restrictions: [],
    })),
    served_model_ids: [],
    compatible_clients: Array.from({ length: shape.clients ?? 0 }, (_, index) => `Client ${index + 1}`),
    privacy: {
      policy_operator: id,
      trains_on_data: {
        status: "not_declared",
        snippet: "",
        source_url: "https://example.com",
        verified_at: "2026-01-01",
      },
      zdr: {
        status: "not_declared",
        snippet: "",
        source_url: "https://example.com",
        verified_at: "2026-01-01",
      },
    },
    plan_restrictions: Array.from({ length: shape.restrictions ?? 0 }, () => "Term"),
    collection_status: "verified",
  }) as Plan;

const heavyPlan = (id: string) =>
  makePlan(id, { tiers: 5, prices: 1, quotas: 3, clients: 4, restrictions: 4 });
const lightPlan = (id: string) => makePlan(id, { tiers: 1, prices: 1, quotas: 1, clients: 1 });

const compactWidthOf: Record<string, number> = {
  "compact-solo": 4,
  "compact-wide": 2,
  "compact-unit": 1,
};

function compactRowsSumToFour(tiles: CompactTile[]): boolean {
  let row = 0;
  for (const tile of tiles) {
    const width = compactWidthOf[tile.kind];
    if (!width || tile.span !== width || row + width > 4) return false;
    row += width;
    if (row === 4) row = 0;
  }
  return row === 0;
}

describe("compact tile weight", () => {
  it("ranks tiers, lead quotas and label length above pending plans", () => {
    const command = plan("commandcode");
    const nano = plan("nano-gpt");
    const pending = plan("kimi-code-plan-cn");

    expect(compactWeight(command)).toBeGreaterThan(compactWeight(nano));
    expect(compactWeight(nano)).toBeGreaterThan(compactWeight(pending));

    const quotaHeavy = makePlan("quota-heavy", { tiers: 1, quotas: 3 });
    const quotaLight = makePlan("quota-light", { tiers: 1, quotas: 1 });
    expect(compactWeight(quotaHeavy)).toBeGreaterThan(compactWeight(quotaLight));

    const longLabel: Plan = { ...quotaLight, operator: "Moore Threads KUAE Cloud", name: "Long Plan Name" };
    expect(compactWeight(longLabel)).toBeGreaterThan(compactWeight(quotaLight));
  });
});

describe("compact bento layout", () => {
  it("keeps the empty state when no plan serves the model", () => {
    const layout = layoutBentoCompact(offers("meta/muse-glimmer-1.5-30b"));
    expect(layout.empty).toBe(true);
    expect(layout.tiles).toEqual([]);
    expect(layout.pending).toEqual([]);
  });

  it("places a lone verified offer in the full-width solo tile", () => {
    const single = offers("alibaba/qwen3-14b");
    expect(single).toHaveLength(1);
    const layout = layoutBentoCompact(single);
    expect(layout.empty).toBe(false);
    expect(layout.tiles.map((t) => [t.plan.id, t.kind, t.span, t.featured, t.pending])).toEqual([
      ["nano-gpt", "compact-solo", 4, true, false],
    ]);
    expect(layout.pending).toEqual([]);
  });

  it("keeps a lone pending offer as a separate solo pending tile", () => {
    const pendingPlan = {
      ...makePlan("pending-only", { tiers: 0 }),
      collection_status: "pending" as const,
    };
    const layout = layoutBentoCompact([pendingPlan]);
    expect(layout.tiles).toEqual([]);
    expect(layout.pending.map((t) => [t.plan.id, t.kind, t.span, t.featured, t.pending])).toEqual([
      ["pending-only", "compact-solo", 4, false, true],
    ]);
  });

  it("keeps pending plans out of the verified grid with one-column pending tiles", () => {
    const layout = layoutBentoCompact(offers("zhipuai/glm-5.3"));
    expect(layout.tiles).toHaveLength(13);
    expect(layout.pending).toHaveLength(2);
    expect(layout.tiles.every((t) => !t.pending && t.plan.collection_status === "verified")).toBe(true);
    expect(layout.pending.map((t) => t.plan.id).sort()).toEqual([
      "alibaba-token-plan-cn",
      "umans-ai-coding-plan",
    ]);
    expect(
      layout.pending.every((t) => t.pending && t.kind === "compact-unit" && t.span === 1 && !t.featured),
    ).toBe(true);
    expect(layout.pending.every((t) => t.plan.collection_status !== "verified")).toBe(true);
  });

  it("orders verified tiles by compact weight and features the canonical first verified plan", () => {
    const canonical = offers("zhipuai/glm-5.3");
    const firstVerified = canonical.find((p) => p.collection_status === "verified");
    const layout = layoutBentoCompact(canonical);
    expect(firstVerified?.id).toBe("alibaba-token-plan");
    expect(layout.tiles.filter((t) => t.featured).map((t) => t.plan.id)).toEqual(["alibaba-token-plan"]);
    for (let index = 1; index < layout.tiles.length; index++) {
      expect(layout.tiles[index - 1].weight).toBeGreaterThanOrEqual(layout.tiles[index].weight);
    }

    const lightFirst = makePlan("first-light", { tiers: 1, quotas: 1 });
    const heavySecond = heavyPlan("second-heavy");
    const featured = layoutBentoCompact([lightFirst, heavySecond]);
    expect(featured.tiles.map((t) => t.plan.id)).toEqual(["second-heavy", "first-light"]);
    expect(featured.tiles.filter((t) => t.featured).map((t) => t.plan.id)).toEqual(["first-light"]);
  });

  it("widens multi-tier plans and plans with three lead quotas before normalizing rows", () => {
    const quotaHeavy = makePlan("quota-heavy", { tiers: 1, quotas: 3 });
    const twoTier = makePlan("two-tier", { tiers: 2, quotas: 1 });
    const light = (id: string) => lightPlan(id);

    const fromQuotas = layoutBentoCompact([quotaHeavy, light("a"), light("b"), light("c")]);
    expect(fromQuotas.tiles.map((t) => [t.plan.id, t.kind, t.span])).toEqual([
      ["quota-heavy", "compact-wide", 2],
      ["a", "compact-unit", 1],
      ["b", "compact-unit", 1],
      ["c", "compact-solo", 4],
    ]);

    const fromTiers = layoutBentoCompact([twoTier, light("a"), light("b"), light("c")]);
    expect(fromTiers.tiles.map((t) => [t.plan.id, t.kind, t.span])).toEqual([
      ["two-tier", "compact-wide", 2],
      ["a", "compact-unit", 1],
      ["b", "compact-unit", 1],
      ["c", "compact-solo", 4],
    ]);
  });

  it("normalizes two, three and four single-tier plans into complete rows", () => {
    const two = layoutBentoCompact([lightPlan("a"), lightPlan("b")]);
    expect(two.tiles.map((t) => t.kind)).toEqual(["compact-wide", "compact-wide"]);

    const three = layoutBentoCompact([lightPlan("a"), lightPlan("b"), lightPlan("c")]);
    expect(three.tiles.map((t) => t.kind)).toEqual(["compact-wide", "compact-unit", "compact-unit"]);

    const four = layoutBentoCompact([lightPlan("a"), lightPlan("b"), lightPlan("c"), lightPlan("d")]);
    expect(four.tiles.map((t) => t.kind)).toEqual([
      "compact-unit",
      "compact-unit",
      "compact-unit",
      "compact-unit",
    ]);

    const five = layoutBentoCompact([
      lightPlan("a"),
      lightPlan("b"),
      lightPlan("c"),
      lightPlan("d"),
      lightPlan("e"),
    ]);
    expect(five.tiles.map((t) => t.kind)).toEqual([
      "compact-unit",
      "compact-unit",
      "compact-unit",
      "compact-unit",
      "compact-solo",
    ]);
  });

  it("packs every verified count 1..12 into rows that sum to four columns", () => {
    for (let count = 1; count <= 12; count++) {
      for (let naturalWide = 0; naturalWide <= count; naturalWide++) {
        const plans = [
          ...Array.from({ length: naturalWide }, (_, i) => heavyPlan(`wide-${i}`)),
          ...Array.from({ length: count - naturalWide }, (_, i) => lightPlan(`light-${i}`)),
        ];
        const layout = layoutBentoCompact(plans);
        expect(layout.tiles, `compact V=${count} wide=${naturalWide}`).toHaveLength(count);
        expect(compactRowsSumToFour(layout.tiles), `compact rows V=${count} wide=${naturalWide}`).toBe(true);
        expect(
          layout.tiles.every((t) => !t.pending),
          `compact verified V=${count} wide=${naturalWide}`,
        ).toBe(true);
        expect(
          layout.tiles.filter((t) => t.featured).length,
          `compact feature V=${count} wide=${naturalWide}`,
        ).toBe(1);
      }
    }
  });

  it("packs every catalog model without holes and keeps pending separate", () => {
    for (const model of bundledCatalog.models) {
      const plans = offers(model.id);
      const layout = layoutBentoCompact(plans);
      if (plans.length === 0) {
        expect(layout.empty, model.id).toBe(true);
        continue;
      }
      expect(layout.empty, model.id).toBe(false);
      expect(layout.tiles.length + layout.pending.length, model.id).toBe(plans.length);
      expect(
        layout.tiles.every((t) => !t.pending && t.plan.collection_status === "verified"),
        model.id,
      ).toBe(true);
      expect(
        layout.pending.every((t) => t.pending && t.plan.collection_status !== "verified"),
        model.id,
      ).toBe(true);
      if (layout.tiles.length > 0) {
        expect(compactRowsSumToFour(layout.tiles), `compact rows ${model.id}`).toBe(true);
      }
    }
  });

  it("is deterministic", () => {
    const plans = offers("zhipuai/glm-5.3");
    expect(layoutBentoCompact(plans)).toEqual(layoutBentoCompact(plans));
  });
});
