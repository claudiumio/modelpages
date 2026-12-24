import type { Market, PlanType } from "../../schema/model";
import type { Entry, PrivacyFacet } from "./entry";

export type Weights = "all" | Entry["weights"];

export interface FilterState {
  view: string | null;
  q: string;
  labs: string[];
  weights: Weights;
  media: string[];
  ctx: number[];
  market: Market[];
  types: PlanType[];
  privacy: PrivacyFacet[];
  priced: boolean;
  hasPlan: boolean;
  /** The lab announced an end for these; the directory hides them unless asked. */
  deprecated: boolean;
}

export const EMPTY: FilterState = {
  view: null,
  q: "",
  labs: [],
  weights: "all",
  media: [],
  ctx: [],
  market: [],
  types: [],
  privacy: [],
  priced: false,
  hasPlan: false,
  deprecated: false,
};

export const VIEWS: Record<string, Partial<FilterState>> = {
  all: {},
  open: { weights: "open" },
  closed: { weights: "closed" },
  image: { media: ["image"] },
  video: { media: ["video"] },
  audio: { media: ["audio"] },
  ctx: { ctx: [1_000_000] },
  plans: { hasPlan: true },
};

export function isFiltered(s: FilterState): boolean {
  return Boolean(
    s.q ||
      s.labs.length ||
      s.media.length ||
      s.ctx.length ||
      s.market.length ||
      s.types.length ||
      s.privacy.length ||
      s.priced ||
      s.hasPlan ||
      s.deprecated ||
      s.weights !== "all",
  );
}

export function matches(e: Entry, s: FilterState): boolean {
  if (s.q) {
    const q = s.q.toLowerCase();
    if (!`${e.name} ${e.lab} ${e.slug} ${e.planNames.join(" ")}`.toLowerCase().includes(q)) return false;
  }
  if (s.labs.length && !s.labs.includes(e.lab)) return false;
  if (s.weights !== "all" && e.weights !== s.weights) return false;
  for (const k of s.media) if (!e.inf.includes(k)) return false;
  for (const t of s.ctx) if (!((e.ctx ?? 0) >= t)) return false;
  if (s.market.length && !s.market.some((m) => e.markets.includes(m))) return false;
  if (s.types.length && !s.types.some((t) => e.types.includes(t))) return false;
  if (s.privacy.length && !s.privacy.some((p) => e.privacy.includes(p))) return false;
  if (s.priced && e.prices.length === 0) return false;
  if (s.hasPlan && e.plans === 0) return false;
  if (e.lifecycle && !s.deprecated) return false;
  return true;
}

export function applyFilters(list: Entry[], s: FilterState): Entry[] {
  return list.filter((e) => matches(e, s));
}

const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

const MARKETS: readonly Market[] = ["intl", "cn"];
const TYPES: readonly PlanType[] = ["coding_plan", "token_plan", "api_plan", "app_membership"];
const PRIVACY: readonly PrivacyFacet[] = ["declared", "ambiguous", "not_declared"];
const MEDIA = ["text", "image", "video", "audio", "pdf"] as const;

const known = <T extends string>(values: string[], allowed: readonly T[]): T[] =>
  values.filter((v): v is T => (allowed as readonly string[]).includes(v));

export function parseParams(params: URLSearchParams): FilterState {
  const weights = params.get("weights");
  const ctx = list(params.get("ctx"))
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  const requestedView = params.get("view");
  const view = requestedView && Object.hasOwn(VIEWS, requestedView) ? VIEWS[requestedView] : undefined;
  const parsed: FilterState = {
    view: view ? requestedView : null,
    q: params.get("q") ?? "",
    labs: list(params.get("lab")),
    weights: weights === "open" || weights === "closed" ? weights : "all",
    media: known(list(params.get("reads")), MEDIA),
    ctx,
    market: known(list(params.get("market")), MARKETS),
    types: known(list(params.get("type")), TYPES),
    privacy: known(list(params.get("privacy")), PRIVACY),
    priced: params.get("priced") === "1",
    hasPlan: params.get("plans") === "1",
    deprecated: params.get("deprecated") === "1",
  };
  // A quick view is a stored set of filters, and a link written by hand carries
  // only `?view=`; without this the tab lights up and nothing is filtered.
  return view ? { ...parsed, ...view } : parsed;
}

export function toParams(s: FilterState): URLSearchParams {
  const p = new URLSearchParams();
  if (s.view) p.set("view", s.view);
  if (s.q) p.set("q", s.q);
  if (s.labs.length) p.set("lab", s.labs.join(","));
  if (s.weights !== "all") p.set("weights", s.weights);
  if (s.media.length) p.set("reads", s.media.join(","));
  if (s.ctx.length) p.set("ctx", s.ctx.join(","));
  if (s.market.length) p.set("market", s.market.join(","));
  if (s.types.length) p.set("type", s.types.join(","));
  if (s.privacy.length) p.set("privacy", s.privacy.join(","));
  if (s.priced) p.set("priced", "1");
  if (s.hasPlan) p.set("plans", "1");
  if (s.deprecated) p.set("deprecated", "1");
  return p;
}

export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}
