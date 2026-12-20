import { describe, expect, it, vi } from "vitest";
import { bundledCatalog } from "../../lib/catalog";
import type { SiteSnapshot } from "../../lib/snapshot";

// The route reads the newest snapshot. Handing it a snapshot whose error text is
// an internal D1 message is how the public body is proven not to carry it.
const state: { snapshot: SiteSnapshot } = { snapshot: null as unknown as SiteSnapshot };
vi.mock("../../lib/snapshot", () => ({ loadSnapshot: async () => state.snapshot }));

const { GET } = await import("./status.json");

const call = async () => {
  const response = await GET({} as never);
  const body = await response.text();
  return { status: response.status, body, json: JSON.parse(body) };
};

describe("GET /api/status.json", () => {
  it("reports a stable code and counts, never the collector's own error text", async () => {
    state.snapshot = {
      catalog: bundledCatalog,
      meta: {
        checked_at: "2026-12-19T09:00:00.000Z",
        sources: [
          {
            plan: "zai-coding-plan",
            url: "https://z.ai/subscribe",
            status: "fetch_failed",
            method: "http",
            literals: 0,
            missing: [],
            observed: [],
            checked_at: "2026-12-19T09:00:00.000Z",
          },
        ],
        warnings: ["zai-coding-plan: page read failed (https://vendor.example/private-path): ECONNREFUSED"],
        errors: [
          "completeness: models fell from 197 to 150; keeping the last snapshot",
          "schema: /models/0/name: must be string",
        ],
        coverage: {},
        join_report: { joined_by_slug: [], unresolved: [] },
        diff: { added: [], removed: [], changed: [], joins: [] },
      },
      publishedAt: "2026-12-19T09:00:00.000Z",
      republishedAt: null,
      checksum: "abc123",
      source: "bundled",
      error: "D1 read failed: D1_ERROR: no such table: snapshots" as never,
    };

    const { status, body, json } = await call();

    expect(status).toBe(200);
    expect(body).not.toContain("D1_ERROR");
    expect(body).not.toContain("no such table");
    expect(body).not.toContain("vendor.example");
    expect(body).not.toContain("ECONNREFUSED");
    expect(body).not.toContain("must be string");
    expect(json).toMatchObject({
      source: "bundled",
      error: "unavailable",
      checksum: "abc123",
      checked_at: "2026-12-19T09:00:00.000Z",
      models: bundledCatalog.models.length,
      plans: bundledCatalog.plans.length,
      errors: 2,
      warnings: 1,
      pages: [
        { plan: "zai-coding-plan", status: "fetch_failed", method: "http", quotas: null, privacy: null },
      ],
    });
  });

  it("serves the bundled edition with no error when no snapshot row exists yet", async () => {
    state.snapshot = {
      catalog: bundledCatalog,
      meta: null,
      publishedAt: null,
      republishedAt: null,
      checksum: null,
      source: "bundled",
    };

    const { json } = await call();

    expect(json).toMatchObject({
      source: "bundled",
      error: null,
      checked_at: null,
      errors: 0,
      warnings: 0,
      pages: [],
    });
    expect(json.models).toBe(bundledCatalog.models.length);
  });
});

describe("public problem codes", () => {
  it.each(["db_unavailable", "snapshot_unreadable"] as const)("passes %s through", async (code) => {
    state.snapshot = {
      catalog: bundledCatalog,
      meta: null,
      publishedAt: null,
      republishedAt: null,
      checksum: null,
      source: "bundled",
      error: code,
    };

    const { json } = await call();

    expect(json.error).toBe(code);
  });
});
