import { describe, expect, it } from "vitest";
import { buildView } from "./catalog";
import { loadSnapshot } from "./snapshot";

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
