// ModelHarbor catalog schema (spike).
// Invariant: every fact shown on the site carries its own provenance, and
// nothing is computed, converted or normalised across plans.
// Language invariant: every string the site prints is English. A vendor string
// copied from a non-English page is translated, and the source text is kept in
// the matching `*_original` field beside it; those fields are never rendered.

export type ISODate = string; // "2026-12-14"; "2026-12" when the source only publishes the month
export type URLString = string;

/** Published as the vendor shows it. No conversion, no derived cost. */
export interface Money {
  amount: number;
  currency: string; // ISO 4217 as published, e.g. "USD"
  period: "month" | "quarter" | "year" | "one_time";
  as_published: string; // "$9.99 / month"
  /** The vendor's own price string when its page is not in English. */
  as_published_original?: string;
}

/** A usage allowance quoted in the vendor's own unit. */
export interface QuotaWindow {
  window: "5h" | "day" | "week" | "month" | "year" | "billing_cycle";
  limit_raw: string; // "6,000 requests"
  /** The vendor's own allowance string when its page is not in English. */
  limit_raw_original?: string;
  unit: "requests" | "credits" | "tokens" | "prompts" | "unknown";
  note?: string;
  note_original?: string;
}

export type Market = "cn" | "intl";

/** The language of the vendor page the plan was read on. */
export type SourceLanguage = "en" | "zh";

export type PlanType =
  | "coding_plan"
  | "app_membership"
  | "api_plan"
  | "token_plan";

/**
 * A single declarative fact plus the paragraph that proves it.
 * `status` separates "the vendor said X" from "nobody said anything":
 * absence of a statement is `not_declared`, never a negative.
 */
export interface Claim<T> {
  status: "declared" | "ambiguous" | "not_declared";
  value?: T;
  /** The clause as the site prints it: verbatim, or a translation of the vendor's wording. */
  snippet: string; // empty only when not_declared
  /** The vendor's own clause when its page is not in English. */
  snippet_original?: string;
  source_url: URLString;
  verified_at: ISODate;
  note?: string;
}

export type TrainsOnData = "yes" | "opt_out" | "no";
export type ZeroDataRetention = "yes" | "conditional" | "no";

export interface Privacy {
  /** Who runs the inference and owns the policy, e.g. "Z.ai". */
  policy_operator: string;
  policy_operator_original?: string;
  trains_on_data: Claim<TrainsOnData>;
  zdr: Claim<ZeroDataRetention>;
}

export interface PlanTier {
  name: string; // "Flash Pro"
  name_original?: string;
  price: Money[];
  quotas: QuotaWindow[];
  restrictions: string[]; // vendor wording, translated when the page is not English
  restrictions_original?: string[];
}

export interface PlanPrivacyOverride {
  model_id: string;
  trains_on_data: Claim<TrainsOnData>;
  zdr: Claim<ZeroDataRetention>;
}

export interface Plan {
  id: string; // stable slug, derived from the source provider id
  name: string;
  operator: string; // vendor that sells the plan
  plan_type: PlanType;
  market: Market; // pricing/quota assumptions the vendor publishes per market
  /** Zh plans must carry the vendor's own string for every field the site prints. */
  source_language?: SourceLanguage; // absent means "en"
  official_url: URLString;
  /** Same underlying plan sold in both markets is two records, not one. */
  audience: "individual" | "team";
  tiers: PlanTier[];
  served_model_ids: string[]; // canonical lab/slug ids
  /** Tools the vendor lists as supported, in the vendor's own naming. */
  compatible_clients: string[];
  privacy: Privacy;
  /**
   * One model the plan serves under different terms: the plan-wide claim stays
   * the vendor's rule, and the model that breaks it keeps the clause that says so.
   */
  privacy_overrides?: PlanPrivacyOverride[];
  /** Where the tier/quota facts came from, if they were curated by hand. */
  pricing_source?: { url: URLString; verified_at: ISODate };
  /**
   * False when the vendor publishes the tiers and their allowances but not
   * their prices. Absent means true: the tier table carries prices.
   */
  price_published?: boolean;
  /** A pending record whose product is read on another plan id. */
  superseded_by?: string;
  collection_status: "verified" | "pending";
  /** The vendor's own terms and caveats, copied whole and never paraphrased. */
  plan_restrictions: string[];
  /** The same terms in the vendor's language when its page is not in English. */
  plan_restrictions_original?: string[];
  notes?: string[];
}

export type ModelKind = "llm" | "image_model" | "video_model" | "audio_model";

export interface ModelLimit {
  context: number; // tokens, as published
  output?: number;
}

/**
 * "retired" when the lab already stopped serving the model, "deprecated" when it
 * published the notice and the shutdown is still ahead.
 */
export type LifecycleStatus = "deprecated" | "retired";

/** The lab's notice that the model is going away, in the shape of weights_source. */
export interface ModelLifecycle {
  status: LifecycleStatus;
  /** The day the lab says the model stops, when it publishes one. */
  ends_on?: ISODate;
  source: {
    /**
     * Where the notice comes from: the lab's own sentence, kept verbatim or
     * translated, or our reading of a table row or of an id that left the list.
     * Absent means "vendor_notice". Absence of a notice is not a notice.
     */
    origin?: "vendor_notice" | "inferred";
    url: URLString;
    /** The notice as the site prints it: verbatim, or a translation of the lab's wording. */
    snippet: string;
    /** The lab's own notice when it is not in English. */
    snippet_original?: string;
    verified_at: ISODate;
    note?: string;
  };
}

export interface Model {
  id: string; // "zhipuai/glm-5.4"
  name: string;
  lab: string; // "Zhipu AI"
  /** Media generators publish no context window; they stay out of LLM filters. */
  kind: ModelKind;
  /**
   * Closed models are only listed when a tracked plan serves them; open-weight
   * models are listed on their own. The UI keeps an open-weight filter.
   */
  weights: "open" | "closed";
  /** The lab's clause behind a weights flag that registry/weights.json corrects. */
  weights_source?: { url: URLString; snippet: string; verified_at: ISODate; note?: string };
  /** Absent means the model is active. registry/lifecycle.json carries the notice. */
  lifecycle?: ModelLifecycle;
  release_date?: ISODate;
  last_updated?: ISODate;
  limit?: ModelLimit; // required for kind "llm", absent for media models
  modalities: {
    input: Array<"text" | "image" | "audio" | "video" | "pdf">;
    output: Array<"text" | "image" | "audio" | "video">;
  };
  capabilities: {
    reasoning: boolean;
    tool_call: boolean;
    attachment: boolean;
    structured_output?: boolean;
  };
  specs_source: {
    url: URLString;
    verified_at: ISODate;
    /** The lab's own clause when the spec was read off its page, not models.dev. */
    snippet?: string;
    note?: string;
  };
}

export interface Catalog {
  schema_version: 1;
  generated_at: string; // ISO timestamp of the generator run
  sources: Array<{
    name: string;
    url: URLString;
    fetched_at: string;
    sha256?: string;
  }>;
  models: Model[];
  plans: Plan[];
}
