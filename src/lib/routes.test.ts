import { describe, expect, it } from "vitest";
import { needsTrailingSlash } from "./routes";

describe("needsTrailingSlash", () => {
  it("redirects the slashless page URLs, including model slugs that contain dots", () => {
    expect(needsTrailingSlash("/about")).toBe(true);
    expect(needsTrailingSlash("/sources")).toBe(true);
    expect(needsTrailingSlash("/models/zhipuai/glm-4.6")).toBe(true);
    expect(needsTrailingSlash("/plans/zai-coding-plan")).toBe(true);
  });

  it("leaves root, canonical slash URLs, API routes and assets alone", () => {
    for (const path of [
      "/",
      "/about/",
      "/sources/",
      "/models/zhipuai/glm-4.6/",
      "/plans/zai-coding-plan/",
      "/api/status.json",
      "/favicon.svg",
      "/og-1200x630.png",
      "/nao-existe",
    ]) {
      expect(needsTrailingSlash(path), path).toBe(false);
    }
  });
});
