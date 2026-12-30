import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/index.astro";

const render = async () => {
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    request: new Request("https://modelpages.aeglelabs.dev/"),
  });
};

describe("directory keyboard and screen-reader markup", () => {
  it("sends the skip link to the listings, which can receive focus", async () => {
    const html = await render();

    expect(html).toContain('<a class="skip" href="#listings">');
    expect(html).toMatch(/<section[^>]*id="listings"[^>]*tabindex="-1"/);
  });

  it("names the search landmark and omits inactive jump letters from aria-current", async () => {
    const html = await render();

    expect(html).toMatch(/<search[^>]*aria-label="Search models"/);
    expect(html).toContain('id="listings"');
    expect(html).not.toContain('aria-current="false"');
  });

  it("describes the mobile filter sheet trigger and its close control", async () => {
    const html = await render();

    expect(html).toMatch(
      /<button[^>]*class="mobilebar__btn"[^>]*aria-expanded="false"[^>]*aria-controls="rail"/,
    );
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-label="Close filters"');
    expect(html).toContain('id="rail"');
  });
});
