import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/404.astro";

const render = async (path: string) => {
  const container = await AstroContainer.create();
  return container.renderToString(Page, {
    request: new Request(`https://modelpages.aeglelabs.dev${path}`),
  });
};

describe("the 404 page", () => {
  it("has one h1 and no canonical or og:url pointing at the missing URL", async () => {
    const html = await render("/nao-existe");

    expect(html).toContain("<h1>No such listing.</h1>");
    expect(html).not.toContain('<link rel="canonical"');
    expect(html).not.toContain('property="og:url"');
  });

  it("asks crawlers not to index it and keeps a focusable main target", async () => {
    const html = await render("/nao-existe");

    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<main id="main" tabindex="-1">');
  });
});
