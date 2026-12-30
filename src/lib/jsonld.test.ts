import { describe, expect, it } from "vitest";
import { catalog } from "./catalog";
import { modelJsonLd, planJsonLd, serializeJsonLd, websiteJsonLd } from "./jsonld";

describe("JSON-LD builders", () => {
  it("describes the site, a model and a plan", () => {
    expect(websiteJsonLd()).toMatchObject({ "@type": "WebSite", url: "https://modelpages.aeglelabs.dev/" });
    const model = catalog.models.find((m) => m.id === "zhipuai/glm-5.3");
    const plan = catalog.plans.find((p) => p.id === "zai-coding-plan");
    expect(model && modelJsonLd(model)).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "GLM-5.3",
      brand: { "@type": "Brand", name: "Zhipu AI" },
      url: "https://modelpages.aeglelabs.dev/models/zhipuai/glm-5.3/",
    });
    expect(plan && planJsonLd(plan)).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Product",
      brand: { "@type": "Brand", name: "Z.ai" },
      url: "https://modelpages.aeglelabs.dev/plans/zai-coding-plan/",
    });
  });

  it("escapes angle brackets so a snippet cannot close the script tag", () => {
    expect(serializeJsonLd({ note: "</script><x>" })).toBe('{"note":"\\u003c/script>\\u003cx>"}');
  });
});
