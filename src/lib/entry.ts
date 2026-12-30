import type { Claim, LifecycleStatus, Market, Model, Plan, PlanType } from "../../schema/model";
import { fmtDateShort } from "./format";

// Types, labels and pure derivations over already-loaded catalog data. Nothing
// here touches data/catalog.json, so the directory island can import it without
// shipping the catalog (or the vendor's own strings) to the browser.

export type PrivacyFacet = "declared" | "ambiguous" | "not_declared";

/** The lab's notice that a model is going away, flattened for the directory island. */
export interface EntryLifecycle {
  status: LifecycleStatus;
  endsOn: string | null;
  /** "vendor_notice" when the lab published the sentence, "inferred" when the seal rests on our reading. */
  origin: "vendor_notice" | "inferred";
}

// release_date is a day ("2026-12-14") or, when the source only publishes the
// month, "2026-12". Anything else is no date at all: the directory never prints
// it and never ranks a model on it.
const ISO_RELEASE = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

export const isoDate = (value: string | null | undefined): string | null => {
  if (!value || !ISO_RELEASE.test(value)) return null;
  const day = value.length === 7 ? `${value}-01` : value;
  const utc = new Date(`${day}T00:00:00Z`);
  // Date rolls 2026-02-31 into March, so ask the calendar and not the shape;
  // a browser that rejects the string outright hands back an invalid date, and
  // getTime() rather than toISOString() is what says so without throwing.
  return !Number.isNaN(utc.getTime()) && utc.toISOString().slice(0, 10) === day ? value : null;
};

export const LIFECYCLE_LABELS: Record<LifecycleStatus, string> = {
  deprecated: "Deprecated",
  retired: "Retired",
};

/** A retired model's date is the day it stopped; only a deprecation has an upcoming end. */
export const lifecycleEnd = (status: LifecycleStatus, endsOn: string | null | undefined) =>
  endsOn ? ` · ${status === "retired" ? "ended" : "ends"} ${fmtDateShort(endsOn)}` : "";

/** What the plan filters ask of one subscription that serves the model. */
export interface OfferFacets {
  market: Market;
  type: PlanType;
  /** Null when the vendor says it does not train: the directory has no facet for that. */
  privacy: PrivacyFacet | null;
  /** A price was read on the vendor's page. */
  priced: boolean;
}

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
  /** Names of the subscriptions that serve this model, for the search box. */
  planNames: string[];
  verified: number;
  prices: string[];
  /** Kept per plan, without repeats, so combined filters have to hold on the same one. */
  offers: OfferFacets[];
  /** Null when the lab says nothing: absence of a notice is not a retirement. */
  lifecycle: EntryLifecycle | null;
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

const CTX_VALUES = [1_000_000, 200_000, 128_000, 32_000];

// One label for a context threshold, shared by the facet row, the quick-view tab and
// the chip that tab leaves behind. The filter is "and up", so the label says it.
export const ctxLabel = (value: number) =>
  `${value % 1_000_000 === 0 ? `${value / 1_000_000}M` : `${value / 1_000}K`} context and up`;

export const CTX_STEPS: Array<[number, string]> = CTX_VALUES.map((value) => [value, ctxLabel(value)]);

export const TYPE_LABELS: Record<PlanType, string> = {
  coding_plan: "Coding plan",
  token_plan: "Token plan",
  api_plan: "API plan",
  app_membership: "Membership",
};

export const MARKET_LABELS: Record<Market, string> = {
  intl: "International",
  cn: "China mainland",
};

/**
 * Counts what the directory lists by default: a model whose lab announced its end
 * is left out, so a facet count and the list a click produces never disagree.
 */
export function buildFacets(all: Entry[]): Facets {
  const list = all.filter((e) => !e.lifecycle);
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
      .map((m) => [m, list.filter((e) => e.offers.some((o) => o.market === m)).length] as [Market, number])
      .filter(([, n]) => n > 0),
    types: (Object.keys(TYPE_LABELS) as PlanType[])
      .map((t) => [t, list.filter((e) => e.offers.some((o) => o.type === t)).length] as [PlanType, number])
      .filter(([, n]) => n > 0),
    privacy: (["declared", "ambiguous", "not_declared"] as const)
      .map(
        (p) =>
          [p, list.filter((e) => e.offers.some((o) => o.privacy === p)).length] as [PrivacyFacet, number],
      )
      .filter(([, n]) => n > 0),
    priced: list.filter((e) => e.offers.some((o) => o.priced)).length,
  };
}

/** The plan was read on a page that is not in English, so its strings are translations. */
export const planIsTranslated = (plan: Plan) =>
  Boolean(
    plan.plan_restrictions_original ||
      plan.privacy.policy_operator_original ||
      plan.privacy.trains_on_data.snippet_original ||
      plan.privacy.zdr.snippet_original ||
      plan.tiers.some(
        (t) =>
          t.name_original ||
          t.restrictions_original?.length ||
          t.quotas.some((q) => q.limit_raw_original || q.note_original),
      ),
  );

export const termsAreTranslated = (plan: Plan) => Boolean(plan.plan_restrictions_original?.length);

export const clauseIsTranslated = (plan: Plan, axis: "trains_on_data" | "zdr") =>
  Boolean(plan.privacy[axis].snippet_original);

/** The privacy claim that governs one model: a model-specific override wins over the plan-wide rule. */
export const planPrivacyFor = (plan: Plan, modelId: string) =>
  plan.privacy_overrides?.find((o) => o.model_id === modelId) ?? plan.privacy;

export type PrivacyStateClass = "yes" | "no" | "opt" | "amb" | "none";
export interface PrivacyState {
  icon: string;
  cls: PrivacyStateClass;
  label: string;
}

/** One label and stamp per privacy claim, shared by the plan sheet and the compact tile. */
export const privacyState = (claim: Claim<unknown>): PrivacyState => {
  if (claim.status === "not_declared") return { icon: "—", cls: "none", label: "Not declared" };
  if (claim.status === "ambiguous") return { icon: "?", cls: "amb", label: "Ambiguous" };
  if (claim.value === "yes") return { icon: "Y", cls: "yes", label: "Yes" };
  if (claim.value === "no") return { icon: "N", cls: "no", label: "No" };
  if (claim.value === "opt_out") return { icon: "×", cls: "opt", label: "Opt-out offered" };
  if (claim.value === "conditional") return { icon: "?", cls: "amb", label: "Conditional" };
  return { icon: "?", cls: "amb", label: "Ambiguous" };
};
