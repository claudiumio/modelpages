import type { Plan } from "../../schema/model";

export type CompactTileKind = "compact-solo" | "compact-wide" | "compact-unit";
export type CompactTileSpan = 1 | 2 | 4;

export interface CompactTile {
  plan: Plan;
  weight: number;
  kind: CompactTileKind;
  span: CompactTileSpan;
  featured: boolean;
  pending: boolean;
}

export interface CompactLayout {
  empty: boolean;
  tiles: CompactTile[];
  pending: CompactTile[];
}

export function isPendingPlan(plan: Plan): boolean {
  return plan.collection_status !== "verified";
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
  if (plans.length === 0) return { empty: true, tiles: [], pending: [] };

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

  if (verified.length === 0) return { empty: false, tiles: [], pending };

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

  return { empty: false, tiles, pending };
}
