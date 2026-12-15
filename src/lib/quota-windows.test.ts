import { describe, expect, it } from "vitest";
import { plansById } from "./catalog";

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
