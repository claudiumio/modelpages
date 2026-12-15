import type { Catalog } from "../../schema/model";
import type { SnapshotMeta } from "../../worker/refresh/snapshot";
import { bundledCatalog } from "./catalog";

// The live catalog comes from the newest published snapshot in D1. Until the
// first cron run (or when the database is unreachable) the bundled edition is
// served, so a deploy is never a blank page.

export interface SiteSnapshot {
  catalog: Catalog;
  meta: SnapshotMeta | null;
  publishedAt: string | null;
  checksum: string | null;
  source: "snapshot" | "bundled";
  error?: string;
}

interface Row {
  published_at: string;
  checksum: string;
  meta: string;
  payload: string;
}

const bundled = (error?: string): SiteSnapshot => ({
  catalog: bundledCatalog,
  meta: null,
  publishedAt: null,
  checksum: null,
  source: "bundled",
  ...(error ? { error } : {}),
});

// One isolate serves many requests; parsing the same ~99 KB snapshot again per
// request would dominate the render time, so the parsed copy is kept by checksum.
let cached: SiteSnapshot | null = null;
let cachedKey = "";

export async function loadSnapshot(): Promise<SiteSnapshot> {
  try {
    const { env } = await import("cloudflare:workers");
    const db = (env as { DB?: D1Database }).DB;
    if (!db) return bundled("D1 binding missing");

    const rows = await db
      .prepare(
        "SELECT published_at, checksum, meta, payload FROM snapshots WHERE status = 'published' ORDER BY id DESC LIMIT 2",
      )
      .all<Row>();
    const list = (rows.results ?? []).filter(Boolean);
    if (!list.length) return bundled();

    for (const [index, row] of list.entries()) {
      const key = `${row.published_at}:${row.checksum}`;
      if (cached && cachedKey === key) return cached;
      try {
        const snapshot: SiteSnapshot = {
          catalog: JSON.parse(row.payload) as Catalog,
          meta: JSON.parse(row.meta) as SnapshotMeta,
          publishedAt: row.published_at,
          checksum: row.checksum,
          source: "snapshot",
        };
        if (index > 0) console.error(`snapshot: newest row unreadable, served the previous one (${key})`);
        cached = snapshot;
        cachedKey = key;
        return snapshot;
      } catch (error) {
        console.error(`snapshot: row ${key} unreadable: ${error instanceof Error ? error.message : error}`);
      }
    }
    return bundled("snapshot payload unreadable");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`snapshot: D1 read failed: ${message}`);
    return bundled(`D1 read failed: ${message}`);
  }
}
