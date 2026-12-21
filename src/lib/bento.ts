import type { Plan } from "../../schema/model";

export const BENTO_VARIANTS = ["feature", "mosaic"] as const;
export type BentoVariant = (typeof BENTO_VARIANTS)[number];

export const BENTO_DENSITIES = ["compact", "comfortable"] as const;
export type BentoDensity = (typeof BENTO_DENSITIES)[number];

export type BentoTileKind = "solo" | "xl" | "wide" | "medium" | "compact";

export type CompactTileKind = "compact-solo" | "compact-wide" | "compact-unit";
export type CompactTileSpan = 1 | 2 | 4;

export interface BentoTile {
  plan: Plan;
  weight: number;
  kind: BentoTileKind;
  featured: boolean;
  pending: boolean;
}

export interface BentoLayout {
  variant: BentoVariant;
  empty: boolean;
  tiles: BentoTile[];
  pending: BentoTile[];
}

export interface CompactTile {
  plan: Plan;
  weight: number;
  kind: CompactTileKind;
  span: CompactTileSpan;
  featured: boolean;
  pending: boolean;
}

export interface CompactLayout {
  density: "compact";
  empty: boolean;
  tiles: CompactTile[];
  pending: CompactTile[];
}

export function parseBentoVariant(value: string | null | undefined): BentoVariant {
  return value?.trim().toLowerCase() === "mosaic" ? "mosaic" : "feature";
}

/**
 * Compact is the default. An explicit density always wins; a missing or unknown
 * density falls back to comfortable when the URL carries a legacy variant link.
 */
export function parseDensity(density: string | null | undefined, variant?: string | null): BentoDensity {
  const explicit = density?.trim().toLowerCase();
  if (explicit === "compact" || explicit === "comfortable") return explicit;
  const legacy = variant?.trim().toLowerCase();
  if (legacy === "feature" || legacy === "mosaic") return "comfortable";
  return "compact";
}

export function isPendingPlan(plan: Plan): boolean {
  return plan.collection_status !== "verified";
}

export function bentoWeight(plan: Plan): number {
  if (isPendingPlan(plan)) return Math.min(plan.compatible_clients.length, 12);
  const tiers = plan.tiers.length;
  const prices = plan.tiers.reduce((count, tier) => count + tier.price.length, 0);
  const quotas = plan.tiers.reduce((count, tier) => count + tier.quotas.length, 0);
  const restrictions = plan.plan_restrictions?.length ?? 0;
  const clients = plan.compatible_clients.length;
  return 100 + tiers * 12 + prices * 3 + quotas * 2 + Math.min(restrictions, 10) * 2 + Math.min(clients, 12);
}

export function bentoKind(plan: Plan, totalOffers: number): BentoTileKind {
  if (totalOffers <= 1) return "solo";
  if (isPendingPlan(plan)) return "compact";
  const weight = bentoWeight(plan);
  if (weight >= 190) return "xl";
  if (plan.tiers.length >= 2 || weight >= 140) return "wide";
  return "medium";
}

export function featureKinds(verified: Plan[]): BentoTileKind[] {
  const count = verified.length;
  if (count === 1) return ["solo"];
  if (count === 2) return ["xl", "xl"];
  if (count === 3) return ["xl", "wide", "wide"];
  if (count === 4) return ["wide", "wide", "wide", "wide"];
  const kinds: BentoTileKind[] = verified.map((plan) => (bentoWeight(plan) >= 190 ? "xl" : "wide"));
  const xl = kinds.flatMap((kind, index) => (kind === "xl" ? [index] : []));
  if (xl.length % 2 === 1) kinds[xl[xl.length - 1]] = "wide";
  const wide = kinds.flatMap((kind, index) => (kind === "wide" ? [index] : []));
  if (wide.length % 2 === 1) kinds[wide[wide.length - 1]] = "solo";
  return kinds;
}

export function mosaicKinds(verified: Plan[]): BentoTileKind[] {
  const count = verified.length;
  if (count === 1) return ["solo"];
  const kinds: BentoTileKind[] = verified.map((plan) => (bentoWeight(plan) >= 190 ? "xl" : "wide"));
  const xl = kinds.flatMap((kind, index) => (kind === "xl" ? [index] : []));
  if (xl.length % 2 === 1) kinds[xl[xl.length - 1]] = "wide";
  const wide = kinds.flatMap((kind, index) => (kind === "wide" ? [index] : []));
  if (wide.length % 3 === 1) {
    kinds[wide[wide.length - 1]] = "solo";
  } else if (wide.length % 3 === 2) {
    kinds[wide[wide.length - 1]] = "xl";
    kinds[wide[wide.length - 2]] = "xl";
  }
  return kinds;
}

const byWeight = (a: Plan, b: Plan) =>
  bentoWeight(b) - bentoWeight(a) || a.operator.localeCompare(b.operator) || a.id.localeCompare(b.id);

export function layoutBento(plans: Plan[], variantInput: string | null | undefined = "feature"): BentoLayout {
  const variant = parseBentoVariant(variantInput);
  if (plans.length === 0) return { variant, empty: true, tiles: [], pending: [] };

  const heroId = plans.find((plan) => !isPendingPlan(plan))?.id;
  const verified = plans.filter((plan) => !isPendingPlan(plan)).sort(byWeight);
  const pendingPlans = plans.filter(isPendingPlan).sort(byWeight);
  const pendingSolo = verified.length === 0 && pendingPlans.length === 1;

  const pending: BentoTile[] = pendingPlans.map((plan) => ({
    plan,
    weight: bentoWeight(plan),
    kind: pendingSolo ? "solo" : "compact",
    featured: false,
    pending: true,
  }));

  if (verified.length === 0) return { variant, empty: false, tiles: [], pending };

  const kinds = variant === "feature" ? featureKinds(verified) : mosaicKinds(verified);
  const tiles: BentoTile[] = verified.map((plan, index) => ({
    plan,
    weight: bentoWeight(plan),
    kind: kinds[index],
    featured: variant === "feature" && plan.id === heroId,
    pending: false,
  }));

  return { variant, empty: false, tiles, pending };
}

/**
 * Compact width follows what stays visible at rest: tiers (lead name, price and
 * the strip of remaining tiers), the lead tier's quota lines, and how long the
 * operator and plan labels run. Terms, clauses and clients stay in the expansion.
 */
export function compactWeight(plan: Plan): number {
  if (isPendingPlan(plan)) return Math.min(plan.compatible_clients.length, 12);
  const tiers = plan.tiers.length;
  const prices = plan.tiers.reduce((count, tier) => count + tier.price.length, 0);
  const leadQuotas = plan.tiers[0]?.quotas.length ?? 0;
  const label = Math.min(Math.floor((plan.operator.length + plan.name.length) / 8), 12);
  return 100 + tiers * 14 + prices * 2 + leadQuotas * 6 + label;
}

const wantsWide = (plan: Plan): boolean => plan.tiers.length >= 2 || (plan.tiers[0]?.quotas.length ?? 0) >= 3;

const byCompactWeight = (a: Plan, b: Plan) =>
  compactWeight(b) - compactWeight(a) || a.operator.localeCompare(b.operator) || a.id.localeCompare(b.id);

function packCompactRows(verified: Plan[]): Plan[][] {
  const rows: Plan[][] = [];
  let row: Plan[] = [];
  let used = 0;
  for (const plan of verified) {
    const span = wantsWide(plan) ? 2 : 1;
    if (used + span > 4 && row.length > 0) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(plan);
    used += span;
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

const normalizedSpans = (count: number): CompactTileSpan[] => {
  if (count <= 1) return [4];
  if (count === 2) return [2, 2];
  if (count === 3) return [2, 1, 1];
  return [1, 1, 1, 1];
};

const kindForSpan = (span: CompactTileSpan): CompactTileKind =>
  span === 4 ? "compact-solo" : span === 2 ? "compact-wide" : "compact-unit";

export function layoutBentoCompact(plans: Plan[]): CompactLayout {
  if (plans.length === 0) return { density: "compact", empty: true, tiles: [], pending: [] };

  const heroId = plans.find((plan) => !isPendingPlan(plan))?.id;
  const verified = plans.filter((plan) => !isPendingPlan(plan)).sort(byCompactWeight);
  const pendingPlans = plans.filter(isPendingPlan).sort(byCompactWeight);
  const pendingSolo = verified.length === 0 && pendingPlans.length === 1;

  const pending: CompactTile[] = pendingPlans.map((plan) => {
    const span: CompactTileSpan = pendingSolo ? 4 : 1;
    return {
      plan,
      weight: compactWeight(plan),
      kind: kindForSpan(span),
      span,
      featured: false,
      pending: true,
    };
  });

  if (verified.length === 0) return { density: "compact", empty: false, tiles: [], pending };

  const tiles: CompactTile[] = [];
  for (const row of packCompactRows(verified)) {
    const spans = normalizedSpans(row.length);
    row.forEach((plan, index) => {
      const span = spans[index];
      tiles.push({
        plan,
        weight: compactWeight(plan),
        kind: kindForSpan(span),
        span,
        featured: plan.id === heroId,
        pending: false,
      });
    });
  }

  return { density: "compact", empty: false, tiles, pending };
}
