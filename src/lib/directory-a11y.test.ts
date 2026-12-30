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
    expect(html).toMatch(
      /<button[^>]*class="sheet-close"[^>]*>Close <span aria-hidden="true">✕<\/span><\/button>/,
    );
    expect(html).toMatch(
      /<section[^>]*id="rail"[^>]*aria-label="Filters"|<section[^>]*aria-label="Filters"[^>]*id="rail"/,
    );
  });

  it("places the mobile Filters button before the listings in tab order", async () => {
    const html = await render();

    const filters = html.indexOf('class="mobilebar__btn"');
    const listings = html.indexOf('id="listings"');
    expect(filters).toBeGreaterThan(-1);
    expect(listings).toBeGreaterThan(-1);
    expect(filters).toBeLessThan(listings);
  });

  it("keeps the header and footer navigation landmarks distinct", async () => {
    const html = await render();

    expect(html).toContain('class="slug__nav" aria-label="Site"');
    expect(html).toContain('class="foot__nav" aria-label="Footer"');
  });

  it("uses pressed buttons for the lab jump strip instead of anchor links", async () => {
    const html = await render();

    expect(html).toMatch(/<fieldset[^>]*class="thumb"[^>]*aria-label="Jump to a lab"/);
    expect(html).toMatch(
      /<fieldset[^>]*class="thumb"[^>]*>[\s\S]*?<button[^>]*type="button"[^>]*aria-pressed="false"/,
    );
    expect(html).not.toMatch(/<nav[^>]*class="thumb"/);
  });

  it("does not skip heading levels in the footer", async () => {
    const html = await render();

    expect(html).toContain("<h2>What we print</h2>");
    expect(html).toContain("<h2>What we leave out</h2>");
    expect(html).not.toContain("<h3>What we print</h3>");
  });
});
