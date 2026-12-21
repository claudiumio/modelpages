import { describe, expect, it, vi } from "vitest";
import type { Claim, Plan } from "../../schema/model";
import { isoDate, planPrivacyFor, privacyState } from "./entry";

// What Firefox and Safari hand back for a day the calendar does not have: an
// Invalid Date, which toISOString() refuses to print.
class RejectingDate extends Date {
  constructor() {
    super(Number.NaN);
  }
}

describe("release dates", () => {
  it("keeps the two precisions the catalog publishes", () => {
    expect(isoDate("2026-12-14")).toBe("2026-12-14");
    expect(isoDate("2025-09")).toBe("2025-09");
    expect(isoDate("2024-02-29")).toBe("2024-02-29");
  });

  it("turns anything that is not a date into no date at all", () => {
    expect(isoDate(null)).toBeNull();
    expect(isoDate(undefined)).toBeNull();
    expect(isoDate("")).toBeNull();
    expect(isoDate("abc")).toBeNull();
    expect(isoDate("2026-1-1")).toBeNull();
    expect(isoDate("2026-13-99")).toBeNull();
    expect(isoDate("2026-00-10")).toBeNull();
    expect(isoDate("2026-12-32")).toBeNull();
    expect(isoDate("2026-02-31")).toBeNull();
    expect(isoDate("2026-02-29")).toBeNull();
    expect(isoDate("2026-12-14T00:00:00Z")).toBeNull();
  });

  it("returns no date instead of throwing when the engine rejects the day", () => {
    vi.stubGlobal("Date", RejectingDate);
    try {
      expect(isoDate("2026-12-14")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const claim = (status: Claim<string>["status"], value?: string): Claim<string> => ({
  status,
  value,
  snippet: "",
  source_url: "https://example.com/policy",
  verified_at: "2026-01-01",
});

describe("privacy states", () => {
  it("maps every claim state to the label, icon and stamp class the sheet prints", () => {
    expect(privacyState(claim("not_declared"))).toEqual({ icon: "—", cls: "none", label: "Not declared" });
    expect(privacyState(claim("ambiguous", "yes"))).toEqual({ icon: "?", cls: "amb", label: "Ambiguous" });
    expect(privacyState(claim("declared", "yes"))).toEqual({ icon: "Y", cls: "yes", label: "Yes" });
    expect(privacyState(claim("declared", "no"))).toEqual({ icon: "N", cls: "no", label: "No" });
    expect(privacyState(claim("declared", "opt_out"))).toEqual({
      icon: "×",
      cls: "opt",
      label: "Opt-out offered",
    });
    expect(privacyState(claim("declared", "conditional"))).toEqual({
      icon: "?",
      cls: "amb",
      label: "Conditional",
    });
    expect(privacyState(claim("declared", "something else"))).toEqual({
      icon: "?",
      cls: "amb",
      label: "Ambiguous",
    });
  });

  it("prefers a model-specific override over the plan-wide privacy claim", () => {
    const plan = {
      id: "plan",
      privacy: {
        policy_operator: "Vendor",
        trains_on_data: claim("declared", "no"),
        zdr: claim("declared", "yes"),
      },
      privacy_overrides: [
        {
          model_id: "lab/model",
          trains_on_data: claim("declared", "yes"),
          zdr: claim("declared", "no"),
        },
      ],
    } as unknown as Plan;
    expect(planPrivacyFor(plan, "lab/model")).toBe(plan.privacy_overrides?.[0]);
    expect(planPrivacyFor(plan, "lab/other")).toBe(plan.privacy);
  });
});
