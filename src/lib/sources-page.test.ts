import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/sources.astro";

const render = async () => {
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    request: new Request("https://modelpages.aeglelabs.dev/sources/"),
  });
};

describe("sources page tables", () => {
  it("uses real tables with scoped headers for the plan and check listings", async () => {
    const html = await render();
    expect(html).toMatch(/<table class="moretable moretable--plans">[\s\S]*?<th scope="col">Operator<\/th>/);
    expect(html).not.toMatch(/<div class="moretable/);
    expect(html).toContain('<aside class="mhead__aside" aria-label="Catalog summary">');
    expect(html).toContain('<aside class="plan-aside" aria-label="Coverage">');
  });
});
