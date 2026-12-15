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
}

const bundled: SiteSnapshot = { catalog: bundledCatalog, meta: null, publishedAt: null };

export async function loadSnapshot(): Promise<SiteSnapshot> {
  try {
    const { env } = await import("cloudflare:workers");
    const db = (env as { DB?: D1Database }).DB;
    if (!db) return bundled;
    const row = await db
      .prepare(
        "SELECT published_at, meta, payload FROM snapshots WHERE status = 'published' ORDER BY id DESC LIMIT 1",
      )
      .first<{ published_at: string; meta: string; payload: string }>();
    if (!row) return bundled;
    return {
      catalog: JSON.parse(row.payload) as Catalog,
      meta: JSON.parse(row.meta) as SnapshotMeta,
      publishedAt: row.published_at,
    };
  } catch {
    return bundled;
  }
}
