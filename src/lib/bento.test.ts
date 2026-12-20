import { describe, expect, it } from "vitest";
import type { Plan } from "../../schema/model";
import { type BentoTile, bentoKind, bentoWeight, layoutBento, parseBentoVariant } from "./bento";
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

const widthOf: Record<string, number> = { xl: 2, wide: 2, medium: 1, solo: 4 };
const heightOf: Record<string, number> = { xl: 2, wide: 1, medium: 1, solo: 1 };
const mosaicWidthOf: Record<string, number> = { xl: 3, wide: 2, medium: 2, solo: 6 };

function fillsFeatureGrid(tiles: BentoTile[]): boolean {
  const occupied = new Set<string>();
  let cursor = { row: 0, col: 0 };
  let maxRow = 0;
  for (const tile of tiles) {
    const width = widthOf[tile.kind];
    const height = heightOf[tile.kind];
    if (!width) return false;
    let placed = false;
    for (let row = cursor.row; !placed; row++) {
      const startCol = row === cursor.row ? cursor.col : 0;
      for (let col = startCol; col + width <= 4; col++) {
        let free = true;
        for (let r = row; r < row + height && free; r++) {
          for (let c = col; c < col + width; c++) {
            if (occupied.has(`${r}:${c}`)) {
              free = false;
              break;
            }
          }
        }
        if (!free) continue;
        for (let r = row; r < row + height; r++) {
          for (let c = col; c < col + width; c++) occupied.add(`${r}:${c}`);
        }
        maxRow = Math.max(maxRow, row + height);
        cursor = col + width === 4 ? { row: row + 1, col: 0 } : { row, col: col + width };
        placed = true;
        break;
      }
    }
  }
  for (let row = 0; row < maxRow; row++) {
    for (let col = 0; col < 4; col++) if (!occupied.has(`${row}:${col}`)) return false;
  }
  return true;
}

function fillsMosaicGrid(tiles: BentoTile[]): boolean {
  let rowSum = 0;
  for (const tile of tiles) {
    const width = mosaicWidthOf[tile.kind];
    if (!width || rowSum + width > 6) return false;
    rowSum += width;
    if (rowSum === 6) rowSum = 0;
  }
  return rowSum === 0;
}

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
    expect(layout.pending).toEqual([]);
  });

  it("places a single verified offer in the full-width solo tile", () => {
    const single = offers("alibaba/qwen3-14b");
    expect(single).toHaveLength(1);
    const layout = layoutBento(single);
    expect(layout.empty).toBe(false);
    expect(layout.tiles.map((t) => [t.plan.id, t.kind, t.featured, t.pending])).toEqual([
      ["nano-gpt", "solo", true, false],
    ]);
    expect(layout.pending).toEqual([]);
  });

  it("keeps a lone pending offer as a separate solo pending tile", () => {
    const layout = layoutBento(offers("bytedance-seed/seed-2.0-mini"));
    expect(layout.tiles).toEqual([]);
    expect(layout.pending.map((t) => [t.plan.id, t.kind, t.featured, t.pending])).toEqual([
      ["volcengine-coding-plan", "solo", false, true],
    ]);
  });

  it("keeps pending plans out of the verified grid, compact and ordered separately", () => {
    const layout = layoutBento(offers("zhipuai/glm-5.3"));
    expect(layout.tiles).toHaveLength(11);
    expect(layout.pending).toHaveLength(4);
    expect(layout.tiles.every((t) => !t.pending && t.plan.collection_status === "verified")).toBe(true);
    expect(layout.tiles.some((t) => t.plan.id.endsWith("-cn"))).toBe(false);
    expect(layout.pending.every((t) => t.plan.collection_status !== "verified" && t.kind === "compact")).toBe(
      true,
    );
  });

  it("awards the feature styling to the first verified plan in canonical order, not the heaviest", () => {
    const canonical = offers("zhipuai/glm-5.3");
    const firstVerified = canonical.find((p) => p.collection_status === "verified");
    const layout = layoutBento(canonical);
    expect(firstVerified?.id).toBe("alibaba-token-plan");
    expect(layout.tiles.find((t) => t.featured)?.plan.id).toBe("alibaba-token-plan");
    expect(layout.tiles[0].plan.id).toBe("commandcode");
    expect(layout.tiles.filter((t) => t.featured)).toHaveLength(1);

    const ata = makePlan("first-light", { tiers: 1, clients: 1 });
    const heavy = heavyPlan("second-heavy");
    const featured = layoutBento([ata, heavy]);
    expect(featured.tiles.filter((t) => t.featured).map((t) => t.plan.id)).toEqual(["first-light"]);
  });

  it("packs the feature variant with even xl and wide rows for every verified count", () => {
    for (let count = 1; count <= 12; count++) {
      for (let naturalXl = 0; naturalXl <= count; naturalXl++) {
        const plans = [
          ...Array.from({ length: naturalXl }, (_, i) => heavyPlan(`xl-${i}`)),
          ...Array.from({ length: count - naturalXl }, (_, i) => lightPlan(`wide-${i}`)),
        ];
        const layout = layoutBento(plans, "feature");
        expect(layout.tiles, `feature V=${count} xl=${naturalXl}`).toHaveLength(count);
        expect(fillsFeatureGrid(layout.tiles), `feature rows V=${count} xl=${naturalXl}`).toBe(true);
        const xl = layout.tiles.filter((t) => t.kind === "xl").length;
        const wide = layout.tiles.filter((t) => t.kind === "wide").length;
        const solo = layout.tiles.flatMap((t, i) => (t.kind === "solo" ? [i] : []));
        if (count >= 5) {
          expect(xl % 2, `feature xl parity V=${count} xl=${naturalXl}`).toBe(0);
          expect(wide % 2, `feature wide parity V=${count} xl=${naturalXl}`).toBe(0);
        }
        expect(solo.length).toBeLessThanOrEqual(1);
        if (solo.length) expect(solo[0], `feature solo last V=${count} xl=${naturalXl}`).toBe(count - 1);
      }
    }
  });

  it("packs the mosaic variant into rows of six in six columns", () => {
    for (let count = 1; count <= 12; count++) {
      for (let naturalXl = 0; naturalXl <= count; naturalXl++) {
        const plans = [
          ...Array.from({ length: naturalXl }, (_, i) => heavyPlan(`xl-${i}`)),
          ...Array.from({ length: count - naturalXl }, (_, i) => lightPlan(`wide-${i}`)),
        ];
        const layout = layoutBento(plans, "mosaic");
        expect(layout.tiles, `mosaic V=${count} xl=${naturalXl}`).toHaveLength(count);
        expect(fillsMosaicGrid(layout.tiles), `mosaic rows V=${count} xl=${naturalXl}`).toBe(true);
        const xl = layout.tiles.filter((t) => t.kind === "xl").length;
        const wide = layout.tiles.filter((t) => t.kind === "wide").length;
        const solo = layout.tiles.flatMap((t, i) => (t.kind === "solo" ? [i] : []));
        expect(xl % 2, `mosaic xl parity V=${count} xl=${naturalXl}`).toBe(0);
        expect(wide % 3, `mosaic wide thirds V=${count} xl=${naturalXl}`).toBe(0);
        expect(solo.length).toBeLessThanOrEqual(1);
        if (solo.length) expect(solo[0], `mosaic solo last V=${count} xl=${naturalXl}`).toBe(count - 1);
        expect(layout.tiles.filter((t) => t.featured)).toHaveLength(0);
      }
    }
  });

  it("packs every catalog model without holes in feature and mosaic", () => {
    for (const model of bundledCatalog.models) {
      const plans = offers(model.id);
      const feature = layoutBento(plans, "feature");
      const mosaic = layoutBento(plans, "mosaic");
      expect(fillsFeatureGrid(feature.tiles), `feature grid ${model.id}`).toBe(true);
      expect(fillsMosaicGrid(mosaic.tiles), `mosaic grid ${model.id}`).toBe(true);
    }
  });

  it("makes the mosaic variant even-width tiles in six columns, distinct from feature", () => {
    const plans = offers("zhipuai/glm-5.3");
    const feature = layoutBento(plans);
    const mosaic = layoutBento(plans, "mosaic");
    expect(mosaic.variant).toBe("mosaic");
    expect(mosaic.tiles.map((t) => t.plan.id)).toEqual(feature.tiles.map((t) => t.plan.id));
    expect(feature.tiles.filter((t) => t.kind === "xl")).toHaveLength(4);
    expect(mosaic.tiles.filter((t) => t.kind === "xl")).toHaveLength(4);
    expect(mosaic.tiles.filter((t) => t.kind === "wide")).toHaveLength(6);
    expect(mosaic.tiles.filter((t) => t.kind === "solo")).toHaveLength(1);
    expect(mosaic.tiles.filter((t) => t.featured)).toHaveLength(0);
  });

  it("is deterministic and falls back to feature on an invented variant", () => {
    const plans = offers("deepseek/deepseek-v4.1-flash-1214");
    expect(layoutBento(plans)).toEqual(layoutBento(plans));
    expect(layoutBento(plans, "list").variant).toBe("feature");
  });
});
