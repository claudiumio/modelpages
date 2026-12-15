import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/models/[...slug].astro";
import { catalog } from "./catalog";

const render = async (id: string) => {
  const model = catalog.models.find((m) => m.id === id);
  if (!model) throw new Error(`model ${id} is missing from the catalog`);
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    props: { model },
    request: new Request(`https://modelpages.aeglelabs.dev/models/${id}/`),
  });
};

describe("model page price copy", () => {
  it("says nothing was read when no plan is verified", async () => {
    const html = await render("zhipuai/glm-4-32b-0414-128k");
    expect(html).toContain("none read yet, so nothing is priced here");
    expect(html).not.toContain("prices exactly as each vendor prints them");
  });

  it("separates priced plans from allowance-only ones", async () => {
    const html = await render("minimax/MiniMax-M3.1-Flash");
    expect(html).toContain("some of those plans print a price and others publish allowances only");
    expect(html).toContain("prices where the vendor publishes one, allowances elsewhere");
    expect(html).not.toContain("every listed subscription carries its vendor's own price");
  });

  it("promises prices when every verified plan publishes one", async () => {
    const html = await render("alibaba/qwen3.5-plus");
    expect(html).toContain("every listed subscription carries its vendor");
    expect(html).toContain("prices exactly as each vendor prints them");
  });
});
