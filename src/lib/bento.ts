import type { Plan } from "../../schema/model";

export const BENTO_VARIANTS = ["feature", "mosaic"] as const;
export type BentoVariant = (typeof BENTO_VARIANTS)[number];

export type BentoTileKind = "solo" | "xl" | "wide" | "medium" | "compact";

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
}

export function parseBentoVariant(value: string | null | undefined): BentoVariant {
  return value?.trim().toLowerCase() === "mosaic" ? "mosaic" : "feature";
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

const byWeight = (a: Plan, b: Plan) =>
  Number(isPendingPlan(a)) - Number(isPendingPlan(b)) ||
  bentoWeight(b) - bentoWeight(a) ||
  a.operator.localeCompare(b.operator) ||
  a.id.localeCompare(b.id);

export function layoutBento(plans: Plan[], variantInput: string | null | undefined = "feature"): BentoLayout {
  const variant = parseBentoVariant(variantInput);
  const sorted = [...plans].sort(byWeight);
  const total = sorted.length;
  if (total === 0) return { variant, empty: true, tiles: [] };
  if (total === 1) {
    const only = sorted[0];
    return {
      variant,
      empty: false,
      tiles: [
        {
          plan: only,
          weight: bentoWeight(only),
          kind: "solo",
          featured: false,
          pending: isPendingPlan(only),
        },
      ],
    };
  }

  const tiles = sorted.map((plan, index) => {
    const pending = isPendingPlan(plan);
    const featured = !pending && variant === "feature" && index === 0;
    let kind = bentoKind(plan, total);
    if (pending) {
      kind = "compact";
    } else if (variant === "feature") {
      if (total === 2) kind = "xl";
      else if (total === 3) kind = index === 0 ? "xl" : "wide";
      else if (total === 4) kind = "wide";
    } else {
      kind = "wide";
    }
    return { plan, weight: bentoWeight(plan), kind, featured, pending };
  });

  return { variant, empty: false, tiles };
}
