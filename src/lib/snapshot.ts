import type { Catalog } from "../../schema/model";
import type { SourceCheck } from "../../worker/refresh/pages";
import type { SnapshotMeta } from "../../worker/refresh/snapshot";
import { bundledCatalog } from "./catalog";
import { fmtCount, fmtDate, fmtNum } from "./format";

// The live catalog comes from the newest published snapshot in D1. Until the
// first cron run (or when the database is unreachable) the bundled edition is
// served, so a deploy is never a blank page.

export interface SiteSnapshot {
  catalog: Catalog;
  meta: SnapshotMeta | null;
  publishedAt: string | null;
  /** When the live row is a republication (revert), the day it was republished. */
  republishedAt: string | null;
  checksum: string | null;
  source: "snapshot" | "bundled";
  /** Why the live snapshot could not be served. The detail stays in the log. */
  error?: SnapshotProblem;
}

/** The only reasons a visitor or a monitor is told about; the text is logged. */
export type SnapshotProblem = "db_unavailable" | "snapshot_unreadable";

const bundled = (error?: SnapshotProblem): SiteSnapshot => ({
  catalog: bundledCatalog,
  meta: null,
  publishedAt: null,
  republishedAt: null,
  checksum: null,
  source: "bundled",
  ...(error ? { error } : {}),
});

// One isolate serves many requests; parsing the same ~99 KB snapshot again per
// request would dominate the render time, so the parsed catalog is kept by
// checksum. Metadata is parsed per request: an identical catalog updates the same
// row's meta, and cached meta would hide a fresh vendor-page flag.
let cached: { checksum: string; catalog: Catalog } | null = null;

export interface SnapshotRow {
  published_at: string;
  republished_at: string | null;
  checksum: string;
  meta: string;
  payload: string;
}

export function pickSnapshot(
  rows: SnapshotRow[],
  cache: { checksum: string; catalog: Catalog } | null,
  onError: (message: string) => void = () => {},
): { snapshot: SiteSnapshot | null; cache: { checksum: string; catalog: Catalog } | null } {
  for (const [index, row] of rows.entries()) {
    try {
      if (cache && cache.checksum === row.checksum) {
        return {
          snapshot: {
            catalog: cache.catalog,
            meta: JSON.parse(row.meta) as SnapshotMeta,
            publishedAt: row.published_at,
            republishedAt: row.republished_at ?? null,
            checksum: row.checksum,
            source: "snapshot",
          },
          cache,
        };
      }
      const snapshot: SiteSnapshot = {
        catalog: JSON.parse(row.payload) as Catalog,
        meta: JSON.parse(row.meta) as SnapshotMeta,
        publishedAt: row.published_at,
        republishedAt: row.republished_at ?? null,
        checksum: row.checksum,
        source: "snapshot",
      };
      if (index > 0) onError(`newest snapshot row unreadable, served the previous one (${row.checksum})`);
      return { snapshot, cache: { checksum: row.checksum, catalog: snapshot.catalog } };
    } catch (error) {
      onError(`row ${row.checksum} unreadable: ${error instanceof Error ? error.message : error}`);
    }
  }
  return { snapshot: null, cache };
}

export async function loadSnapshot(): Promise<SiteSnapshot> {
  try {
    const { env } = await import("cloudflare:workers");
    const db = (env as { DB?: D1Database }).DB;
    if (!db) {
      console.error("snapshot: D1 binding missing");
      return bundled("db_unavailable");
    }

    const rows = await db
      .prepare(
        "SELECT published_at, republished_at, checksum, meta, payload FROM snapshots WHERE status = 'published' ORDER BY id DESC LIMIT 2",
      )
      .all<SnapshotRow>();
    const list = (rows.results ?? []).filter(Boolean);
    if (!list.length) return bundled();

    const picked = pickSnapshot(list, cached, (message) => console.error(`snapshot: ${message}`));
    cached = picked.cache;
    return picked.snapshot ?? bundled("snapshot_unreadable");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`snapshot: D1 read failed: ${message}`);
    return bundled("db_unavailable");
  }
}

export interface ProbeCounts {
  /** Plans whose record was read from their page: `collection_status: "verified"`. */
  verified: number;
  /** Of those, the plans whose tiers publish a vendor price. */
  priced: number;
  /** Plans whose docs page confirmed the recorded quota strings. */
  quotas: number;
  /** Plans whose policy page confirmed the recorded privacy paragraph. */
  privacy: number;
}

// A quota read and a policy read are probes of their own: the count of verified
// plans says the price page was read, nothing more. Counting each claim from the
// probe that made it keeps the sentence on the right side of "what was not read is
// not claimed".
export function probeCounts(sources: SourceCheck[]): { quotas: number; privacy: number } {
  return {
    quotas: sources.filter((check) => check.quotas?.status === "ok").length,
    privacy: sources.filter((check) => check.privacy?.status === "ok").length,
  };
}

export function readNote(counts: ProbeCounts): string {
  const probes = [
    counts.quotas ? `quota page confirmed the recorded quotas for ${fmtCount(counts.quotas, "plan")}` : null,
    counts.privacy ? `policy page confirmed the privacy terms for ${fmtCount(counts.privacy, "plan")}` : null,
  ].filter((line): line is string => Boolean(line));
  // The record, not this pass: a verified plan was read on the vendor's page when
  // it was curated, and a page that failed tonight keeps that record.
  const read = `Recorded from the vendor's own page: ${fmtCount(counts.verified, "plan")}; ${fmtNum(
    counts.priced,
  )} of them publish a price.`;
  const claims = probes.length
    ? ` The ${probes.join("; the ")}.`
    : " No quota or policy probe confirmed the recorded strings on this pass.";
  return `${read}${claims} The rest are mapped to a vendor's model list and marked not read yet.`;
}

// The sentence above the page checks. A republication keeps the catalog's own
// `checked_at` (deliberately: no vendor page was read), so the day it was
// republished comes from the row's `republished_at` and never from `checked_at`.
export function passNote(snapshot: SiteSnapshot): string {
  const meta = snapshot.meta;
  if (meta?.republished_from) {
    // The row carries the republication day; a row written before that column
    // existed still has its own published_at, which is the same moment.
    const at = snapshot.republishedAt ?? snapshot.publishedAt;
    const on = at ? ` on ${fmtDate(at.slice(0, 10))}` : "";
    const originally = fmtDate(meta.republished_from.published_at.slice(0, 10));
    return `Republished${on}: these readings come from snapshot #${meta.republished_from.id}, originally published ${originally}. No vendor page was read in the republication.`;
  }
  if (meta?.checked_at) {
    return `Every six hours the collector re-reads the page each verified plan cites and checks that the strings on record are still printed. Last pass: ${fmtDate(meta.checked_at)}.`;
  }
  return "The collector has not published a snapshot yet, so this edition is the catalog committed with the last deploy.";
}
