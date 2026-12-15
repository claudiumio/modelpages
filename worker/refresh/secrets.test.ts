import { describe, expect, it } from "vitest";
import { configuredSecret, NOT_CONFIGURED } from "./secrets";

describe("secrets", () => {
  it("treats a missing secret and the deploy placeholder as not configured", () => {
    expect(configuredSecret(undefined)).toBeNull();
    expect(configuredSecret("")).toBeNull();
    expect(configuredSecret("   ")).toBeNull();
    expect(configuredSecret(NOT_CONFIGURED)).toBeNull();
    expect(configuredSecret(` ${NOT_CONFIGURED} `)).toBeNull();
  });

  it("returns a real value unchanged", () => {
    expect(configuredSecret("a1b2c3")).toBe("a1b2c3");
  });
});
