import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "./headers";

describe("security headers", () => {
  it("sends HSTS beside the existing document and API headers", () => {
    expect(SECURITY_HEADERS["strict-transport-security"]).toBe("max-age=31536000");
    expect(SECURITY_HEADERS["content-security-policy"]).toContain("default-src 'self'");
    expect(SECURITY_HEADERS["x-content-type-options"]).toBe("nosniff");
  });
});
