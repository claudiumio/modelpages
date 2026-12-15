import raw from "../../data/catalog.json";
import type { Catalog, Market, Model, Plan, PlanType } from "../../schema/model";

// The catalog arrives either from the live snapshot or from the bundled copy;
// this module derives the same view for both.
export const bundledCatalog = raw as unknown as Catalog;

export type PrivacyFacet = "declared" | "ambiguous" | "not_declared";

export interface Entry {
  slug: string;
  name: string;
  lab: string;
  kind: Model["kind"];
  weights: Model["weights"];
  ctx: number | null;
  inf: string[];
  out: string[];
  reasoning: boolean;
  tools: boolean;
  released: string | null;
  plans: number;
  verified: number;
  prices: string[];
  markets: Market[];
  types: PlanType[];
  privacy: PrivacyFacet[];
}

export interface Facets {
  labs: Array<[string, number]>;
  media: Array<[string, number]>;
  ctx: Array<[number, number]>;
  market: Array<[Market, number]>;
  types: Array<[PlanType, number]>;
  privacy: Array<[PrivacyFacet, number]>;
  priced: number;
}

export const CTX_STEPS: Array<[number, string]> = [
  [1_000_000, "1M tokens and up"],
  [200_000, "200K and up"],
  [128_000, "128K and up"],
  [32_000, "32K and up"],
];

export const TYPE_LABELS: Record<PlanType, string> = {
  coding_plan: "Coding plan",
  token_plan: "Token plan",
  api_plan: "API plan",
  app_membership: "Membership",
};

const MARKET_RANK: Record<Market, number> = { intl: 0, cn: 1 };

export const MARKET_LABELS: Record<Market, string> = {
  intl: "International",
  cn: "China mainland",
};

export function sortOffers(plans: Plan[]): Plan[] {
  return [...plans].sort((a, b) => {
    const m = MARKET_RANK[a.market] - MARKET_RANK[b.market];
    return m !== 0 ? m : (a.operator || "").localeCompare(b.operator || "") || a.id.localeCompare(b.id);
  });
}

function privacyFacet(plan: Plan): PrivacyFacet | null {
  const claim = plan.privacy.trains_on_data;
  if (claim.status === "not_declared") return "not_declared";
  if (claim.status === "ambiguous") return "ambiguous";
  return claim.value === "no" ? null : "declared";
}

export function buildFacets(list: Entry[]): Facets {
  const countBy = <T>(get: (e: Entry) => T[]): Map<T, number> => {
    const out = new Map<T, number>();
    for (const e of list) for (const v of get(e)) out.set(v, (out.get(v) ?? 0) + 1);
    return out;
  };

  return {
    labs: [...countBy((e) => [e.lab]).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    media: (["text", "image", "video", "audio", "pdf"] as const)
      .map((k) => [k, list.filter((e) => e.inf.includes(k)).length] as [string, number])
      .filter(([, n]) => n > 0),
    ctx: CTX_STEPS.map(([v]) => [v, list.filter((e) => (e.ctx ?? 0) >= v).length] as [number, number]),
    market: (["intl", "cn"] as const)
      .map((m) => [m, list.filter((e) => e.markets.includes(m)).length] as [Market, number])
      .filter(([, n]) => n > 0),
    types: (Object.keys(TYPE_LABELS) as PlanType[])
      .map((t) => [t, list.filter((e) => e.types.includes(t)).length] as [PlanType, number])
      .filter(([, n]) => n > 0),
    privacy: (["declared", "ambiguous", "not_declared"] as const)
      .map((p) => [p, list.filter((e) => e.privacy.includes(p)).length] as [PrivacyFacet, number])
      .filter(([, n]) => n > 0),
    priced: list.filter((e) => e.prices.length > 0).length,
  };
}

export interface CatalogView {
  catalog: Catalog;
  offersByModel: Map<string, Plan[]>;
  modelsById: Map<string, Model>;
  plansById: Map<string, Plan>;
  offersForModel: (modelId: string) => Plan[];
  modelsForPlan: (plan: Plan) => Model[];
  entries: Entry[];
  summary: {
    models: number;
    open: number;
    closed: number;
    plans: number;
    verified: number;
    withPlan: number;
    media: (kind: string) => number;
    ctx: (tokens: number) => number;
    generatedAt: string;
  };
}

// A snapshot object is reused across requests in the isolate, so the derived view
// is memoised per catalog instead of rebuilt on every render.
const views = new WeakMap<Catalog, CatalogView>();

export function buildView(catalog: Catalog): CatalogView {
  const memo = views.get(catalog);
  if (memo) return memo;
  const offersByModel = new Map<string, Plan[]>();
  for (const plan of catalog.plans) {
    for (const id of plan.served_model_ids) {
      const list = offersByModel.get(id) ?? [];
      list.push(plan);
      offersByModel.set(id, list);
    }
  }
  for (const [id, list] of offersByModel) offersByModel.set(id, sortOffers(list));

  const modelsById = new Map(catalog.models.map((m) => [m.id, m]));
  const plansById = new Map(catalog.plans.map((p) => [p.id, p]));
  const offersForModel = (modelId: string): Plan[] => offersByModel.get(modelId) ?? [];
  const modelsForPlan = (plan: Plan): Model[] =>
    plan.served_model_ids.map((id) => modelsById.get(id)).filter((m): m is Model => Boolean(m));

  const toEntry = (model: Model): Entry => {
    const offers = offersForModel(model.id);
    const verified = offers.filter((p) => p.collection_status === "verified");
    return {
      slug: model.id,
      name: model.name,
      lab: model.lab,
      kind: model.kind,
      weights: model.weights,
      ctx: model.limit?.context ?? null,
      inf: model.modalities.input,
      out: model.modalities.output,
      reasoning: model.capabilities.reasoning,
      tools: model.capabilities.tool_call,
      released: model.release_date ?? null,
      plans: offers.length,
      verified: verified.length,
      prices: verified.flatMap((p) => p.tiers.flatMap((t) => t.price.map((x) => x.as_published))),
      markets: [...new Set(offers.map((p) => p.market))],
      types: [...new Set(offers.map((p) => p.plan_type))],
      privacy: [...new Set(offers.map(privacyFacet).filter((x): x is PrivacyFacet => x !== null))],
    };
  };

  const entries: Entry[] = catalog.models.map(toEntry);

  const summary = {
    models: entries.length,
    open: entries.filter((e) => e.weights === "open").length,
    closed: entries.filter((e) => e.weights === "closed").length,
    plans: catalog.plans.length,
    verified: catalog.plans.filter((p) => p.collection_status === "verified").length,
    withPlan: entries.filter((e) => e.plans > 0).length,
    media: (k: string) => entries.filter((e) => e.inf.includes(k)).length,
    ctx: (n: number) => entries.filter((e) => (e.ctx ?? 0) >= n).length,
    generatedAt: catalog.generated_at,
  };

  const view: CatalogView = {
    catalog,
    offersByModel,
    modelsById,
    plansById,
    offersForModel,
    modelsForPlan,
    entries,
    summary,
  };
  views.set(catalog, view);
  return view;
}

const bundled = buildView(bundledCatalog);

export const catalog = bundled.catalog;
export const offersByModel = bundled.offersByModel;
export const modelsById = bundled.modelsById;
export const plansById = bundled.plansById;
export const offersForModel = bundled.offersForModel;
export const modelsForPlan = bundled.modelsForPlan;
export const entries = bundled.entries;
export const summary = bundled.summary;
