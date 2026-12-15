import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/index.astro";

const CJK = /[\p{Script=Han}]/u;

const render = async () => {
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    request: new Request("https://modelpages.aeglelabs.dev/"),
  });
};

describe("directory page language", () => {
  it("renders the island without any non-English text", async () => {
    const html = await render();
    const line = html.split("\n").find((text) => CJK.test(text));
    expect(line).toBeUndefined();
  });

  it("prints the directory, so the island actually rendered", async () => {
    const html = await render();
    expect(html).toContain("Find the model.");
    expect(html).toContain("translated into English");
  });
});
