// Port of scripts/validate.mjs for the Worker: the editorial invariants a catalog
// must satisfy before it may be published. The join-baseline pin stays a CI gate
// for the repository copy; at runtime a pin would block new models from entering,
// so join changes are recorded in the snapshot metadata instead.

import type { Catalog } from "../../schema/model";

const isUrl = (value: unknown) => typeof value === "string" && /^https:\/\//.test(value);
const isDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function validateCatalog(catalog: Catalog): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (where: string, message: string) => errors.push(`${where}: ${message}`);
  const warn = (where: string, message: string) => warnings.push(`${where}: ${message}`);

  const modelIds = new Set<string>();
  for (const model of catalog.models) {
    const where = `model ${model.id}`;
    if (modelIds.has(model.id)) fail(where, "duplicate id");
    modelIds.add(model.id);
    if (!model.id.includes("/")) fail(where, "id must be lab/slug");
    if (!["open", "closed"].includes(model.weights)) fail(where, "weights must be open|closed");
    if (!["llm", "image_model", "video_model", "audio_model"].includes(model.kind)) fail(where, "bad kind");
    if (model.kind === "llm" && !((model.limit?.context ?? 0) > 0)) fail(where, "LLM without context limit");
    if (!model.modalities?.input?.length || !model.modalities?.output?.length)
      fail(where, "modalities incomplete");
    if (!isUrl(model.specs_source?.url) || !isDate(model.specs_source?.verified_at))
      fail(where, "specs_source incomplete");
  }

  const servedAnywhere = new Set(catalog.plans.flatMap((plan) => plan.served_model_ids));
  for (const model of catalog.models) {
    if (model.weights === "closed" && !servedAnywhere.has(model.id)) {
      fail(`model ${model.id}`, "closed-weight model listed without a plan serving it");
    }
  }

  const planIds = new Set<string>();
  for (const plan of catalog.plans) {
    const where = `plan ${plan.id}`;
    if (planIds.has(plan.id)) fail(where, "duplicate id");
    planIds.add(plan.id);
    if (!isUrl(plan.official_url)) fail(where, "official_url must be https");
    if (!Array.isArray(plan.compatible_clients)) fail(where, "compatible_clients must be an array");
    if (!plan.served_model_ids?.length) fail(where, "serves no model");
    for (const id of plan.served_model_ids) {
      if (!modelIds.has(id)) warn(where, `serves ${id}, which is outside the catalog`);
    }
    if (plan.collection_status === "verified" && !plan.tiers.length)
      fail(where, "verified plan without tiers");
    if (plan.collection_status === "verified" && !plan.pricing_source)
      fail(where, "verified plan without pricing_source");
    if (plan.price_published !== undefined && typeof plan.price_published !== "boolean")
      fail(where, `price_published must be a boolean, not ${JSON.stringify(plan.price_published)}`);
    if (plan.superseded_by !== undefined) {
      if (typeof plan.superseded_by !== "string" || !/^[a-z0-9-]+$/.test(plan.superseded_by))
        fail(where, "superseded_by must be a plan id");
      else if (plan.superseded_by === plan.id) fail(where, "superseded_by points at the plan itself");
    }
    if (plan.collection_status === "verified") {
      const priced = plan.tiers.some((tier) => (tier.price ?? []).length > 0);
      if (plan.price_published === false && priced)
        fail(where, "price_published is false but a tier carries a price");
      if (plan.price_published !== false && !priced)
        fail(where, "verified plan with no price must set price_published: false");
    }

    for (const tier of plan.tiers) {
      const tw = `${where} / tier ${tier.name}`;
      if (!tier.name) fail(tw, "tier without name");
      if (!Array.isArray(tier.price)) fail(tw, "price must be an array (empty when unpublished)");
      for (const price of tier.price ?? []) {
        if (!(price.amount > 0)) fail(tw, "price amount must be positive");
        if (!/^[A-Z]{3}$/.test(price.currency ?? "")) fail(tw, "currency must be ISO 4217");
        if (!["month", "quarter", "year", "one_time"].includes(price.period)) fail(tw, "bad price period");
        if (!price.as_published) {
          fail(tw, "price needs as_published text");
          continue;
        }
        const printed = Number(
          (String(price.as_published).match(/\d[\d,\s]*(?:\.\d+)?/) ?? [""])[0].replace(/[,\s]/g, ""),
        );
        if (!Number.isFinite(printed) || Math.abs(printed - price.amount) > 0.005) {
          fail(tw, `as_published "${price.as_published}" does not print the amount ${price.amount}`);
        }
      }
      for (const quota of tier.quotas ?? []) {
        if (!quota.limit_raw) fail(tw, "quota without limit_raw");
        if (quota.unit !== "unknown" && !/[0-9]/.test(quota.limit_raw))
          warn(tw, `quota "${quota.limit_raw}" has no number`);
      }
    }

    for (const axis of ["trains_on_data", "zdr"] as const) {
      const claim = plan.privacy?.[axis];
      if (!claim) {
        fail(where, `privacy.${axis} missing`);
        continue;
      }
      if (!["declared", "ambiguous", "not_declared"].includes(claim.status))
        fail(where, `bad ${axis} status`);
      if (!isUrl(claim.source_url) || !isDate(claim.verified_at))
        fail(where, `${axis} needs https source and date`);
      if (claim.status === "not_declared") {
        if (claim.snippet) fail(where, `${axis} is not_declared but carries a snippet`);
        if (claim.value) fail(where, `${axis} is not_declared but carries a value`);
      } else if (!claim.snippet || claim.snippet.length < 12 || !claim.value) {
        fail(where, `${axis} is ${claim.status} without value and snippet`);
      }
    }
  }

  for (const plan of catalog.plans) {
    if (!plan.superseded_by) continue;
    const target = catalog.plans.find((candidate) => candidate.id === plan.superseded_by);
    if (!target) {
      fail(`plan ${plan.id}`, `superseded_by points at ${plan.superseded_by}, which is not a tracked plan`);
    } else if (target.collection_status !== "verified") {
      fail(
        `plan ${plan.id}`,
        `superseded_by points at ${target.id}, which is itself ${target.collection_status}`,
      );
    }
  }

  const forbidden = JSON.stringify(catalog).match(
    /effective_cost|cost_per_token|converted_usd|normalized_price/g,
  );
  if (forbidden) fail("catalog", `contains a derived-cost field: ${forbidden[0]}`);

  return { errors, warnings };
}

/**
 * A dump that arrives truncated must not overwrite a fuller snapshot. The gate
 * compares counts with the last published catalog; 90% mirrors the mpox panel.
 */
export function completenessErrors(previous: Catalog | null, next: Catalog): string[] {
  if (!previous) return [];
  const errors: string[] = [];
  for (const [label, before, after] of [
    ["models", previous.models.length, next.models.length],
    ["plans", previous.plans.length, next.plans.length],
    [
      "verified plans",
      previous.plans.filter((p) => p.collection_status === "verified").length,
      next.plans.filter((p) => p.collection_status === "verified").length,
    ],
  ] as const) {
    if (before > 0 && after < Math.floor(before * 0.9)) {
      errors.push(`completeness: ${label} fell from ${before} to ${after}; keeping the last snapshot`);
    }
  }
  return errors;
}
