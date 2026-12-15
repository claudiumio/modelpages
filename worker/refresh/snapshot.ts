// Snapshot storage in D1. A run either publishes a complete, valid catalog as a
// new row (one atomic insert) or records why it refused; the last published row
// stays live either way. Readers always take the newest published row.

import type { Catalog } from "../../schema/model";
import type { JoinReport } from "./catalog";
import type { SourceCheck } from "./pages";

export interface CatalogDiff {
  added: string[];
  removed: string[];
  changed: Array<{ id: string; fields: string[] }>;
  joins: Array<{ plan: string; gained: string[]; lost: string[] }>;
}

export interface SnapshotMeta {
  checked_at: string;
  /** Set when the row is a republication of an older snapshot (revert path). */
  republished_from?: { id: number; published_at: string };
  sources: SourceCheck[];
  warnings: string[];
  errors: string[];
  coverage: Record<string, unknown>;
  join_report: JoinReport;
  diff: CatalogDiff;
}

export interface StoredSnapshot {
  id: number;
  status: "published" | "rejected";
  checksum: string;
  published_at: string;
  checked_at: string;
  meta: SnapshotMeta;
  payload: Catalog;
}

const MODEL_FIELDS = ["name", "kind", "weights", "release_date", "limit", "modalities", "capabilities"];

export function diffCatalogs(previous: Catalog | null, next: Catalog): CatalogDiff {
  const before = new Map((previous?.models ?? []).map((model) => [model.id, model]));
  const after = new Map(next.models.map((model) => [model.id, model]));
  const added = [...after.keys()].filter((id) => !before.has(id)).sort();
  const removed = [...before.keys()].filter((id) => !after.has(id)).sort();
  const changed: CatalogDiff["changed"] = [];
  for (const [id, model] of after) {
    const old = before.get(id);
    if (!old) continue;
    const fields = MODEL_FIELDS.filter(
      (field) =>
        JSON.stringify((old as unknown as Record<string, unknown>)[field] ?? null) !==
        JSON.stringify((model as unknown as Record<string, unknown>)[field] ?? null),
    );
    if (fields.length) changed.push({ id, fields });
  }
  changed.sort((a, b) => a.id.localeCompare(b.id));

  const oldPlans = new Map((previous?.plans ?? []).map((plan) => [plan.id, plan]));
  const joins: CatalogDiff["joins"] = [];
  for (const plan of next.plans) {
    const old = oldPlans.get(plan.id);
    if (!old) continue;
    const was = new Set(old.served_model_ids);
    const now = new Set(plan.served_model_ids);
    const gained = [...now].filter((id) => !was.has(id)).sort();
    const lost = [...was].filter((id) => !now.has(id)).sort();
    if (gained.length || lost.length) joins.push({ plan: plan.id, gained, lost });
  }
  return { added, removed, changed, joins };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readCurrentSnapshot(db: D1Database | null): Promise<StoredSnapshot | null> {
  if (!db) return null;
  const row = await db
    .prepare(
      "SELECT id, status, checksum, published_at, checked_at, meta, payload FROM snapshots WHERE status = 'published' ORDER BY id DESC LIMIT 1",
    )
    .first<{
      id: number;
      status: "published";
      checksum: string;
      published_at: string;
      checked_at: string;
      meta: string;
      payload: string;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    checksum: row.checksum,
    published_at: row.published_at,
    checked_at: row.checked_at,
    meta: JSON.parse(row.meta) as SnapshotMeta,
    payload: JSON.parse(row.payload) as Catalog,
  };
}

export async function recordRejectedRun(
  db: D1Database,
  input: { checked_at: string; error: string; now: Date },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO snapshots (status, checksum, published_at, checked_at, error, meta, payload) VALUES ('rejected', ?, ?, ?, ?, '{}', '{}')",
    )
    .bind(await sha256Hex(input.error), input.now.toISOString(), input.checked_at, input.error)
    .run();
}

/** Published rows kept for rollback and audit: ten days at four runs a day. */
export const RETENTION_ROWS = 40;

export async function revertSnapshot(
  db: D1Database,
  now: Date,
): Promise<{ status: "reverted" | "nothing"; id?: number; from?: number }> {
  const rows = await db
    .prepare(
      "SELECT id, payload, meta, published_at FROM snapshots WHERE status = 'published' ORDER BY id DESC LIMIT 2",
    )
    .all<{ id: number; payload: string; meta: string; published_at: string }>();
  const live = rows.results?.[0];
  const previous = rows.results?.[1];
  // Reverts alternate between the two newest catalogs, so there is normally
  // something to publish. Two adjacent rows can still hold the same catalog (an
  // older write path allowed it), and reverting to it would only stamp a
  // republication mark on a row nobody sees; then this run writes nothing.
  if (!previous || previous.payload === live?.payload) return { status: "nothing" };

  const catalog = JSON.parse(previous.payload) as Catalog;
  const meta = JSON.parse(previous.meta) as SnapshotMeta;
  // The vendor was read when the snapshot was first published; a revert must not
  // make /sources claim a fresh reading. Only the republication moment is recorded.
  meta.republished_from = { id: previous.id, published_at: previous.published_at ?? now.toISOString() };
  const result = await publishSnapshot(db, {
    catalog,
    meta,
    errors: [],
    now,
    republishedAt: now.toISOString(),
  });
  // Nothing is older than the live catalog to go back to (two reverts in a row
  // alternate, so this also covers a republication that proved to be a no-op).
  if (result.status !== "published") return { status: "nothing" };
  return { status: "reverted", id: result.id, from: previous.id };
}

export type PublishResult =
  | { status: "published"; id: number; checksum: string }
  | { status: "unchanged"; id: number; checksum: string }
  | { status: "rejected"; errors: string[] };

export async function publishSnapshot(
  db: D1Database,
  input: { catalog: Catalog; meta: SnapshotMeta; errors: string[]; now: Date; republishedAt?: string },
): Promise<PublishResult> {
  const payload = JSON.stringify(input.catalog);
  const checksum = await sha256Hex(payload);
  const meta = JSON.stringify(input.meta);

  if (input.errors.length) {
    await db
      .prepare(
        "INSERT INTO snapshots (status, checksum, published_at, checked_at, error, meta, payload) VALUES ('rejected', ?, ?, ?, ?, ?, ?)",
      )
      .bind(checksum, input.now.toISOString(), input.meta.checked_at, input.errors.join(" | "), meta, payload)
      .run();
    return { status: "rejected", errors: input.errors };
  }

  const current = await readCurrentSnapshot(db);
  if (current && current.checksum === checksum) {
    // Same catalog: keep the row, refresh what the last reading saw. A revert that
    // lands on the same catalog still records the republication moment, so
    // /sources can date it instead of printing "Republished" without a day.
    await db
      .prepare(
        "UPDATE snapshots SET checked_at = ?, meta = ?, republished_at = COALESCE(?, republished_at) WHERE id = ?",
      )
      .bind(input.meta.checked_at, meta, input.republishedAt ?? null, current.id)
      .run();
    return { status: "unchanged", id: current.id, checksum };
  }

  // D1 serialises writes, so the guard below is what protects against two runs
  // publishing the same catalog; a unique index cannot, because republishing a
  // catalogue that still sits in history (revert, or an upstream A→B→A flip) is a
  // legitimate publication and must never fail.
  const republishedAt = input.republishedAt ?? null;
  const guarded = await db
    .prepare(
      "INSERT INTO snapshots (status, checksum, published_at, checked_at, meta, payload, republished_at) " +
        "SELECT 'published', ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (" +
        "SELECT 1 FROM snapshots WHERE status = 'published' AND checksum = ?) RETURNING id",
    )
    .bind(checksum, input.now.toISOString(), input.meta.checked_at, meta, payload, republishedAt, checksum)
    .first<{ id: number }>();
  let id: number | undefined = guarded?.id;

  if (!id) {
    const current = await readCurrentSnapshot(db);
    const currentChecksum = current?.checksum ?? "";
    if (current && current.checksum === checksum) {
      await db
        .prepare(
          "UPDATE snapshots SET checked_at = ?, meta = ?, republished_at = COALESCE(?, republished_at) WHERE id = ?",
        )
        .bind(input.meta.checked_at, meta, input.republishedAt ?? null, current.id)
        .run();
      return { status: "unchanged", id: current.id, checksum };
    }
    // The same content was published earlier in history (A → B → A): publish it
    // again as the newest row, keeping the catalog's own dates untouched. The
    // inserted row is conditional on `current` still being the newest publication,
    // so two overlapping runs cannot duplicate it.
    const repeated = await db
      .prepare(
        "INSERT INTO snapshots (status, checksum, published_at, checked_at, meta, payload, republished_at) " +
          "SELECT 'published', ?, ?, ?, ?, ?, ? WHERE (" +
          "SELECT checksum FROM snapshots WHERE status = 'published' ORDER BY id DESC LIMIT 1) = ? RETURNING id",
      )
      .bind(
        checksum,
        input.now.toISOString(),
        input.meta.checked_at,
        meta,
        payload,
        republishedAt,
        currentChecksum,
      )
      .first<{ id: number }>();
    id = repeated?.id;
    if (!id) {
      // Another run published between our read and this insert; nothing to write.
      const latest = await readCurrentSnapshot(db);
      if (latest) return { status: "unchanged", id: latest.id, checksum: latest.checksum };
      throw new Error("snapshot insert lost the race and found no published row");
    }
  }
  if (!id) throw new Error("snapshot insert returned no id");

  // Keep the audit trail bounded by publication count, so a long run of rejected
  // rows cannot push the previous publication out of the rollback window.
  const olderThan = "SELECT id FROM snapshots WHERE status = ? ORDER BY id DESC LIMIT 1 OFFSET ?";
  await db
    .prepare(`DELETE FROM snapshots WHERE status = 'published' AND id < (${olderThan})`)
    .bind("published", RETENTION_ROWS - 1)
    .run();
  await db
    .prepare(`DELETE FROM snapshots WHERE status = 'rejected' AND id < (${olderThan})`)
    .bind("rejected", RETENTION_ROWS - 1)
    .run();
  return { status: "published", id, checksum };
}
