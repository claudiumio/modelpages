import { describe, expect, it } from "vitest";
import { fmtCount } from "./format";

describe("fmtCount", () => {
  it("keeps the singular for one", () => {
    expect(fmtCount(1, "model")).toBe("1 model");
  });

  it("pluralises zero and many", () => {
    expect(fmtCount(0, "model")).toBe("0 models");
    expect(fmtCount(12, "model")).toBe("12 models");
  });

  it("keeps the count formatted like the rest of the page", () => {
    expect(fmtCount(1200, "request")).toBe("1,200 requests");
  });
});
