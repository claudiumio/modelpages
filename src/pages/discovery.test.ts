import { describe, expect, it, vi } from "vitest";
import { bundledCatalog } from "../lib/catalog";
import type { SiteSnapshot } from "../lib/snapshot";

vi.mock("../lib/snapshot", () => ({ loadSnapshot: async () => snapshot() }));

const snapshot = (): SiteSnapshot => ({
  catalog: bundledCatalog,
  meta: null,
  publishedAt: null,
  republishedAt: null,
  checksum: null,
  source: "bundled",
});

const { GET: sitemap } = await import("./sitemap.xml");
const { GET: robots } = await import("./robots.txt");
const { GET: llms } = await import("./llms.txt");

describe("discovery routes", () => {
  it("serves a sitemap with the home, static pages, every model and every verified plan", async () => {
    const response = await sitemap({} as never);
    const body = await response.text();
    expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(body).toContain("<loc>https://modelpages.aeglelabs.dev/</loc>");
    expect(body).toContain("<loc>https://modelpages.aeglelabs.dev/about/</loc>");
    expect(body).toContain("<loc>https://modelpages.aeglelabs.dev/sources/</loc>");
    expect(body).toContain(
      "<loc>https://modelpages.aeglelabs.dev/models/reflection/beam-1.0-501b-a23b/</loc>",
    );
    expect(body).toContain("<loc>https://modelpages.aeglelabs.dev/plans/zai-coding-plan/</loc>");

    const verified = bundledCatalog.plans.filter((plan) => plan.collection_status === "verified");
    const urlCount = (body.match(/<loc>/g) ?? []).length;
    expect(urlCount).toBe(3 + bundledCatalog.models.length + verified.length);
  });

  it("serves robots.txt pointing at the sitemap", async () => {
    const response = await robots({} as never);
    const body = await response.text();
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(body).toBe("User-agent: *\nAllow: /\n\nSitemap: https://modelpages.aeglelabs.dev/sitemap.xml\n");
  });

  it("serves an llms.txt index of pages, plans and models", async () => {
    const response = await llms({} as never);
    const body = await response.text();
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(body).toContain("# ModelPages");
    expect(body).toContain("- [Home](https://modelpages.aeglelabs.dev/)");
    expect(body).toContain("- [GLM-5.3](https://modelpages.aeglelabs.dev/models/zhipuai/glm-5.3/): Zhipu AI");
    expect(body).toContain(
      "- [Z.AI Coding Plan](https://modelpages.aeglelabs.dev/plans/zai-coding-plan/): Z.ai",
    );
  });
});
