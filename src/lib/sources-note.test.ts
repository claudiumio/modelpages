import { describe, expect, it } from "vitest";
import type { SourceCheck } from "../../worker/refresh/pages";
import { probeCounts, readNote } from "./snapshot";

const check = (over: Partial<SourceCheck>): SourceCheck => ({
  plan: "acme-coding-plan",
  url: "https://acme.dev/plan",
  status: "ok",
  method: "http",
  literals: 1,
  missing: [],
  observed: [],
  checked_at: "2026-12-15",
  ...over,
});

describe("the /sources reading sentence", () => {
  it("counts a quota or policy read only when that probe came back ok", () => {
    const counts = probeCounts([
      check({ quotas: { url: "u", checked: 1, status: "ok", missing: [] } }),
      check({ quotas: { url: "u", checked: 1, status: "partial", missing: ["x"] } }),
      check({ quotas: { url: "u", checked: 1, status: "fetch_failed", missing: ["x"] } }),
      check({}),
      check({ privacy: { url: "u", checked: 1, status: "ok", missing: [] } }),
      check({ privacy: { url: "u", checked: 1, status: "unreadable", missing: ["x"] } }),
    ]);

    expect(counts).toEqual({ quotas: 1, privacy: 1 });
  });

  it("derives every claim from its own probe, not from the verified-plans count", () => {
    expect(readNote({ verified: 15, priced: 12, quotas: 4, privacy: 1 })).toBe(
      "Recorded from the vendor's own page: 15 plans; 12 of them publish a price. " +
        "The quota page confirmed the recorded quotas for 4 plans; the policy page confirmed the privacy terms for 1 plan. " +
        "The rest are mapped to a vendor's model list and marked not read yet.",
    );
  });

  it("follows the data when a probe stops reading", () => {
    expect(readNote({ verified: 15, priced: 12, quotas: 0, privacy: 0 })).toBe(
      "Recorded from the vendor's own page: 15 plans; 12 of them publish a price. " +
        "No quota or policy probe confirmed the recorded strings on this pass. " +
        "The rest are mapped to a vendor's model list and marked not read yet.",
    );
  });
});
