import { describe, expect, it } from "vitest";
import { buildView } from "./catalog";
import { loadSnapshot, passNote, pickSnapshot } from "./snapshot";

describe("snapshot", () => {
  it("falls back to the bundled edition when no database is bound", async () => {
    const snapshot = await loadSnapshot();
    expect(snapshot.meta).toBeNull();
    expect(snapshot.publishedAt).toBeNull();
    expect(snapshot.catalog.models.length).toBe(buildView(snapshot.catalog).summary.models);
    expect(snapshot.catalog.models.length).toBeGreaterThan(0);
  });

  it("derives the directory view from a live catalog the same as from the bundled one", async () => {
    const { catalog } = await loadSnapshot();
    const view = buildView(catalog);
    expect(view.summary.plans).toBe(catalog.plans.length);
    expect(view.entries.every((entry) => entry.plans >= 0)).toBe(true);
    const first = view.entries.find((entry) => entry.plans > 0);
    expect(first && view.offersForModel(first.slug).length).toBe(first?.plans);
  });
});

describe("snapshot cache", () => {
  it("keeps the parsed catalog but always reads fresh metadata for the same checksum", async () => {
    const { pickSnapshot } = await import("./snapshot");
    const { bundledCatalog } = await import("./catalog");
    const row = (checksum: string, checkedAt: string) => ({
      published_at: "2026-12-15T00:00:00.000Z",
      republished_at: null,
      checksum,
      payload: JSON.stringify(bundledCatalog),
      meta: JSON.stringify({
        checked_at: checkedAt,
        sources: [
          {
            plan: "p",
            status: "literals_missing",
            method: "http",
            literals: 1,
            missing: ["$18/month"],
            observed: [],
            checked_at: checkedAt,
          },
        ],
        warnings: [],
        errors: [],
        coverage: {},
        join_report: { joined_by_slug: [], unresolved: [] },
        diff: { added: [], removed: [], changed: [], joins: [] },
      }),
    });
    const cache = { checksum: "abc", catalog: bundledCatalog };
    const picked = pickSnapshot([row("abc", "2026-12-15")], cache);
    expect(picked.snapshot?.catalog).toBe(bundledCatalog);
    expect(picked.snapshot?.meta?.sources[0].status).toBe("literals_missing");
    expect(picked.cache?.checksum).toBe("abc");
  });

  it("falls back to the previous row when the newest payload cannot be parsed", async () => {
    const { pickSnapshot } = await import("./snapshot");
    const { bundledCatalog } = await import("./catalog");
    const meta = JSON.stringify({
      checked_at: "2026-12-15",
      sources: [],
      warnings: [],
      errors: [],
      coverage: {},
      join_report: { joined_by_slug: [], unresolved: [] },
      diff: { added: [], removed: [], changed: [], joins: [] },
    });
    const errors: string[] = [];
    const picked = pickSnapshot(
      [
        {
          published_at: "2026-12-15T06:00:00.000Z",
          republished_at: null,
          checksum: "new",
          payload: "{broken",
          meta,
        },
        {
          published_at: "2026-12-15T00:00:00.000Z",
          republished_at: null,
          checksum: "old",
          payload: JSON.stringify(bundledCatalog),
          meta,
        },
      ],
      null,
      (message) => errors.push(message),
    );
    expect(picked.snapshot?.checksum).toBe("old");
    expect(errors.join(" ")).toContain("unreadable");
  });
});

describe("republication note", () => {
  const meta = (extra: Record<string, unknown>) =>
    JSON.stringify({
      checked_at: "2026-12-10",
      sources: [],
      warnings: [],
      errors: [],
      coverage: {},
      join_report: { joined_by_slug: [], unresolved: [] },
      diff: { added: [], removed: [], changed: [], joins: [] },
      ...extra,
    });

  it("dates a republished snapshot from republished_at, not from the preserved checked_at", async () => {
    const { bundledCatalog } = await import("./catalog");
    const picked = pickSnapshot(
      [
        {
          published_at: "2026-12-15T09:00:00.000Z",
          republished_at: "2026-12-15T09:00:00.000Z",
          checksum: "abc",
          payload: JSON.stringify(bundledCatalog),
          meta: meta({ republished_from: { id: 4, published_at: "2026-12-03T06:00:00.000Z" } }),
        },
      ],
      null,
    );
    expect(picked.snapshot?.republishedAt).toBe("2026-12-15T09:00:00.000Z");
    expect(picked.snapshot && passNote(picked.snapshot)).toBe(
      "Republished on 15 December 2026: these readings come from snapshot #4, originally published 3 December 2026. No vendor page was read in the republication.",
    );
  });

  it("dates a republication from published_at when the row has no republished_at of its own", async () => {
    const { bundledCatalog } = await import("./catalog");
    const picked = pickSnapshot(
      [
        {
          published_at: "2026-12-15T09:00:00.000Z",
          republished_at: null,
          checksum: "abc",
          payload: JSON.stringify(bundledCatalog),
          meta: meta({ republished_from: { id: 4, published_at: "2026-12-03T06:00:00.000Z" } }),
        },
      ],
      null,
    );
    expect(picked.snapshot && passNote(picked.snapshot)).toBe(
      "Republished on 15 December 2026: these readings come from snapshot #4, originally published 3 December 2026. No vendor page was read in the republication.",
    );
  });

  it("keeps checked_at for the last pass of a normal run", async () => {
    const { bundledCatalog } = await import("./catalog");
    const picked = pickSnapshot(
      [
        {
          published_at: "2026-12-15T09:00:00.000Z",
          republished_at: null,
          checksum: "abc",
          payload: JSON.stringify(bundledCatalog),
          meta: meta({ checked_at: "2026-12-15" }),
        },
      ],
      null,
    );
    expect(picked.snapshot && passNote(picked.snapshot)).toBe(
      "Every six hours the collector re-reads the page each verified plan cites and checks that the strings on record are still printed. Last pass: 15 December 2026.",
    );
  });
});
