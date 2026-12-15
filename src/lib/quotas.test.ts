import { describe, expect, it } from "vitest";
import { quotaLine, quotaValue } from "./quotas";

const quota = (limit_raw: string, unit: "credits" | "requests" | "prompts" | "tokens" | "unknown") => ({
  window: "month" as const,
  limit_raw,
  unit,
});

describe("quota formatting", () => {
  it("appends the unit when the vendor string does not carry it", () => {
    expect(quotaValue(quota("20,000", "credits"))).toBe("20,000 credits");
    expect(quotaLine(quota("20,000", "credits"))).toBe("month: 20,000 credits");
  });

  it("keeps a vendor string that already names its unit", () => {
    expect(quotaValue(quota("6,000 requests", "requests"))).toBe("6,000 requests");
    expect(quotaValue(quota("up to about 1,200 requests", "requests"))).toBe("up to about 1,200 requests");
  });

  it("renders an unknown unit as the raw string only", () => {
    expect(quotaValue(quota("3× Go usage", "unknown"))).toBe("3× Go usage");
    expect(quotaLine(quota("3× Go usage", "unknown"))).toBe("month: 3× Go usage");
  });
});
