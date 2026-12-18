// One collection run: read models.dev, re-read the vendor pages, rebuild the
// catalog, validate it and publish it as a new snapshot. The site reads the
// snapshot, so an update needs no rebuild and no pull request.

import lifecycle from "../../registry/lifecycle.json";
import labModels from "../../registry/models.json";
import names from "../../registry/names.json";
import registry from "../../registry/plans.json";
import specs from "../../registry/specs.json";
import weights from "../../registry/weights.json";
import type { Catalog } from "../../schema/model";
import {
  buildCatalog,
  type CuratedDoc,
  type InjectedModel,
  type LifecycleOverride,
  type NameOverride,
  type RawDump,
  type RegistryEntry,
  type SpecsOverride,
  type WeightsOverride,
} from "./catalog";
import { verifySources } from "./pages";
import { createCloudflareReader, fetchModelsDev, type RefreshEnv } from "./reader";
import {
  diffCatalogs,
  publishSnapshot,
  readCurrentSnapshot,
  recordRejectedRun,
  revertSnapshot,
  type SnapshotMeta,
  type StoredSnapshot,
  sha256Hex,
} from "./snapshot";
import { completenessErrors, validateCatalog } from "./validate";

const curatedModules = import.meta.glob<CuratedDoc>("../../curated/*.json", {
  eager: true,
  import: "default",
});

/** Republishes the previous snapshot as the newest one; the rollback path. */
export async function revertToPrevious(env: RefreshEnv, now: Date = new Date()) {
  return revertSnapshot(env.DB, now);
}

export interface RefreshOutcome {
  status: "published" | "unchanged" | "rejected";
  id?: number;
  errors: string[];
  checked_at: string;
}

// A run that throws must still leave an audit row before the failure surfaces, so
// the cron invocation fails visibly and the manual trigger reports the same reason.
export async function runRefreshAudited(env: RefreshEnv, now: Date = new Date()): Promise<RefreshOutcome> {
  try {
    return await runRefresh(env, now);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejectedRun(env.DB, {
      checked_at: now.toISOString().slice(0, 10),
      error: `refresh crashed: ${message}`,
      now,
    }).catch(() => {});
    console.error(`refresh crashed: ${message}`);
    throw error;
  }
}

export async function runRefresh(env: RefreshEnv, now: Date = new Date()): Promise<RefreshOutcome> {
  const today = now.toISOString().slice(0, 10);
  let previous: StoredSnapshot | null = null;
  try {
    previous = await readCurrentSnapshot(env.DB);
  } catch (error) {
    // "No snapshot yet" and "the snapshot could not be read" are different: without
    // the previous catalog the completeness gate cannot run, and publishing then
    // would let a truncated dump replace a fuller one.
    const reason = `snapshot read failed, completeness gate unavailable: ${messageOf(error)}`;
    await recordRejectedRun(env.DB, { checked_at: today, error: reason, now });
    return { status: "rejected", errors: [reason], checked_at: today };
  }

  let dump: RawDump;
  let dumpSha: string;
  try {
    const fetched = await fetchModelsDev();
    dump = fetched.json as RawDump;
    dumpSha = await sha256Hex(fetched.body);
  } catch (error) {
    const reason = `models.dev fetch failed: ${messageOf(error)}`;
    await recordRejectedRun(env.DB, { checked_at: today, error: reason, now });
    return { status: "rejected", errors: [reason], checked_at: today };
  }

  const curated = Object.values(curatedModules);
  const sources = await verifySources(
    curated,
    createCloudflareReader(env),
    today,
    Object.fromEntries((registry.plans as RegistryEntry[]).map((plan) => [plan.id, plan.official_url])),
  );

  let catalog: Catalog;
  let coverage: Record<string, unknown>;
  let joinReport: SnapshotMeta["join_report"];
  let weightsDropped: string[] = [];
  let namesDropped: string[] = [];
  let lifecycleDropped: string[] = [];
  try {
    const built = buildCatalog({
      dump,
      registry: registry.plans as RegistryEntry[],
      curated,
      weights: weights.models as WeightsOverride[],
      names: names.models as NameOverride[],
      lifecycle: lifecycle.models as LifecycleOverride[],
      specs: specs.models as SpecsOverride[],
      models: labModels.models as InjectedModel[],
      today,
      dumpSha,
    });
    catalog = built.catalog;
    coverage = built.coverage as unknown as Record<string, unknown>;
    joinReport = built.joinReport;
    weightsDropped = built.weightsDropped;
    namesDropped = built.namesDropped;
    lifecycleDropped = built.lifecycleDropped;
  } catch (error) {
    const reason = `catalog build failed: ${messageOf(error)}`;
    await recordRejectedRun(env.DB, { checked_at: today, error: reason, now });
    return { status: "rejected", errors: [reason], checked_at: today };
  }

  const structure = validateCatalog(catalog);
  const errors = [...structure.errors, ...completenessErrors(previous?.payload ?? null, catalog)];
  // A page that failed or changed shape keeps its last verified record, so it is a
  // flag for a human read, not a reason to stop publishing the rest of the catalog.
  const flagged = [
    ...sources
      .filter(
        (source) =>
          source.status !== "ok" && source.status !== "no_pricing_source" && source.status !== "not_checked",
      )
      .map((source) => `source ${source.plan}: ${source.status}${source.error ? ` (${source.error})` : ""}`),
    ...sources
      .filter(
        (source) =>
          source.quotas && (source.quotas.status === "partial" || source.quotas.status === "fetch_failed"),
      )
      .map((source) => `quotas ${source.plan}: ${source.quotas?.status} (${source.quotas?.url})`),
    ...sources
      .filter(
        (source) =>
          source.privacy && (source.privacy.status === "partial" || source.privacy.status === "fetch_failed"),
      )
      .map((source) => `privacy ${source.plan}: ${source.privacy?.status} (${source.privacy?.url})`),
    ...weightsDropped.map((id) => `weights ${id}: no model in the dump, correction not applied`),
    ...namesDropped.map((id) => `name ${id}: no model in the dump, correction not applied`),
    ...lifecycleDropped.map((id) => `lifecycle ${id}: no model in the dump, notice not applied`),
  ];

  const meta: SnapshotMeta = {
    checked_at: today,
    sources,
    warnings: [...structure.warnings, ...flagged],
    errors,
    coverage,
    join_report: joinReport,
    diff: diffCatalogs(previous?.payload ?? null, catalog),
  };

  const result = await publishSnapshot(env.DB, { catalog, meta, errors, now });
  if (result.status === "rejected") {
    return { status: "rejected", errors: result.errors, checked_at: today };
  }
  return { status: result.status, id: result.id, errors: [], checked_at: today };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
