import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog, plansById } from "./catalog";

// Only the vendor's page says which window a quota applies to, and the catalog
// validator cannot see it: swapping a "day" for a "week" keeps every invariant
// green while making the page tell a reader the wrong thing. These windows are
// the ones read on each vendor page on 2026-12-15.
const windows = (id: string) =>
  Object.fromEntries(
    (plansById.get(id)?.tiers ?? []).map((tier) => [tier.name, tier.quotas.map((q) => q.window)]),
  );

describe("quota windows come from the vendor page", () => {
  it("OpenCode Go: 5-hour, weekly and monthly on Go, monthly on the paid tiers", () => {
    expect(windows("opencode-go")).toEqual({
      Go: ["5h", "week", "month"],
      "Go Plus": ["month"],
      "Go Teams": ["month"],
    });
  });

  it("ClinePass: one allowance measured over a billing cycle", () => {
    expect(windows("cline-pass")).toEqual({ ClinePass: ["billing_cycle"] });
  });

  it("Synthetic: no numeric allowance while the table and the page disagree on the window", () => {
    expect(windows("synthetic")).toEqual({ Go: [], Standard: [], Big: [], Bigger: [] });
  });

  it("Ollama Cloud: monthly usage credits", () => {
    expect(windows("ollama-cloud")).toEqual({ Pro: ["month"], Max: ["month"], Team: ["month"] });
  });

  it("Venice: a daily post allowance plus monthly credits", () => {
    expect(windows("venice")).toEqual({ Pro: ["day", "month"], "Pro Plus": ["month"], Max: ["month"] });
  });
});

// Production rebuilds the catalog from curated/ on every refresh, so a window typo
// there reaches the page with the bundled data still clean. This is the seam.
describe("the curated windows are the ones the catalog publishes", () => {
  it("carries every curated quota window into data/catalog.json unchanged", () => {
    const dir = join(__dirname, "../../curated");
    const curated = readdirSync(dir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")));
    const published = new Map(catalog.plans.map((plan) => [plan.id, plan]));
    const windows = (tiers: Array<{ name: string; quotas?: Array<{ window: string }> }>) =>
      JSON.stringify(tiers.map((tier) => [tier.name, (tier.quotas ?? []).map((q) => q.window)]));
    const drifted = curated
      .filter((doc) => published.has(doc.plan_id))
      .filter((doc) => {
        const plan = published.get(doc.plan_id);
        return plan !== undefined && windows(doc.tiers ?? []) !== windows(plan.tiers);
      })
      .map((doc) => doc.plan_id);
    expect(drifted).toEqual([]);
  });
});
