import raw from "../../data/catalog.json";
import type { Catalog, Claim, Market, Model, Plan, TrainsOnData } from "../../schema/model";
import { type Entry, type OfferFacets, type PrivacyFacet, planPrivacyFor } from "./entry";

// Everything that does not need the catalog itself lives in ./entry, so the
// directory island can import it without pulling data/catalog.json (and the
// vendor's own strings) into the browser bundle.
export {
  buildFacets,
  CTX_STEPS,
  clauseIsTranslated,
  type Entry,
  type Facets,
  MARKET_LABELS,
  type PrivacyFacet,
  planIsTranslated,
  TYPE_LABELS,
  termsAreTranslated,
} from "./entry";

// The catalog arrives either from the live snapshot or from the bundled copy;
// this module derives the same view for both.
export const bundledCatalog = raw as unknown as Catalog;

const MARKET_RANK: Record<Market, number> = { intl: 0, cn: 1 };

export function sortOffers(plans: Plan[]): Plan[] {
  return [...plans].sort((a, b) => {
    const m = MARKET_RANK[a.market] - MARKET_RANK[b.market];
    return m !== 0 ? m : (a.operator || "").localeCompare(b.operator || "") || a.id.localeCompare(b.id);
  });
}

function privacyFacet(claim: Claim<TrainsOnData>): PrivacyFacet | null {
  if (claim.status === "not_declared") return "not_declared";
  if (claim.status === "ambiguous") return "ambiguous";
  return claim.value === "no" ? null : "declared";
}

const offerFacets = (modelId: string, plan: Plan): OfferFacets => ({
  market: plan.market,
  type: plan.plan_type,
  privacy: privacyFacet(planPrivacyFor(plan, modelId).trains_on_data),
  priced: plan.collection_status === "verified" && plan.tiers.some((t) => t.price.length > 0),
});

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
    /** Models whose lab has not announced an end: what the directory counts. */
    active: number;
    /** Listings the directory keeps out of the default view. */
    deprecated: number;
    open: number;
    activeOpen: number;
    activeClosed: number;
    activeWithPlan: number;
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
      planNames: [...new Set(offers.map((offer) => offer.name))],
      verified: verified.length,
      prices: verified.flatMap((p) => p.tiers.flatMap((t) => t.price.map((x) => x.as_published))),
      offers: [
        ...new Map(
          offers.map((offer) => offerFacets(model.id, offer)).map((o) => [JSON.stringify(o), o]),
        ).values(),
      ],
      lifecycle: model.lifecycle
        ? {
            status: model.lifecycle.status,
            endsOn: model.lifecycle.ends_on ?? null,
            origin: model.lifecycle.source.origin ?? "vendor_notice",
          }
        : null,
    };
  };

  const entries: Entry[] = catalog.models.map(toEntry);

  const active = entries.filter((e) => !e.lifecycle);
  const summary = {
    models: entries.length,
    // The directory counts what is still in service: a deprecated listing is
    // hidden by default, so it never inflates "All models" or a facet.
    active: active.length,
    deprecated: entries.length - active.length,
    // /about/ and /sources/ read these as whole-catalog coverage, so the totals
    // stay totals and the directory takes the active* ones beside them.
    open: entries.filter((e) => e.weights === "open").length,
    closed: entries.filter((e) => e.weights === "closed").length,
    plans: catalog.plans.length,
    verified: catalog.plans.filter((p) => p.collection_status === "verified").length,
    withPlan: entries.filter((e) => e.plans > 0).length,
    activeOpen: active.filter((e) => e.weights === "open").length,
    activeClosed: active.filter((e) => e.weights === "closed").length,
    activeWithPlan: active.filter((e) => e.plans > 0).length,
    media: (k: string) => active.filter((e) => e.inf.includes(k)).length,
    ctx: (n: number) => active.filter((e) => (e.ctx ?? 0) >= n).length,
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
