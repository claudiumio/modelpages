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
  it("says no subscription serves an open-weight model nobody sells yet", async () => {
    const html = await render("meta/muse-glimmer-1.5-30b");
    expect(html).toContain('mhead__count">0<');
    expect(html).toContain("subscriptions serve this model. No tracked subscription serves this model yet.");
    expect(html).toContain(
      "<strong>No plan we track serves Muse Glimmer 1.5.</strong> It is listed because it is open weight",
    );
    expect(html).toContain("released 18 Dec 2026");
    expect(html).toContain("open weights");
    expect(html).toContain("1,048,576");
    expect(html).toContain("text, image, video");
    expect(html).toContain("13 of the 52 layers are full attention");
    // The search and social preview carries the same zero: a page that prints no
    // plan may not promise "the subscriptions that serve it".
    expect(html).toContain('<meta name="description" content="Muse Glimmer 1.5 from Meta');
    expect(html).toContain("No tracked subscription serves it yet.");
    expect(html).not.toContain("The subscriptions that serve it.");
  });

  it("prints the lab's window where the records disagree with it", async () => {
    const card = await render("alibaba/qwen3-235b-a22b");
    expect(card).toContain("<dt>Context window</dt><dd>131,072</dd>");
    expect(card).toContain("Reasoning</dt><dd>yes");
    expect(card).toContain("https://huggingface.co/Qwen/Qwen3-235B-A22B");

    // The dump's own records print no reasoning flag for these two, the cards do.
    for (const id of ["alibaba/qwen3-30b-a3b", "moonshotai/kimi-k2.5"]) {
      const html = await render(id);
      expect(html, id).toContain("Reasoning</dt><dd>yes");
    }
    const k2 = await render("moonshotai/kimi-k2");
    expect(k2).toContain("Reasoning</dt><dd>no");
  });

  it("says nothing was read when no plan is verified", async () => {
    const html = await render("zhipuai/glm-4-32b-0414-128k");
    expect(html).toContain("none read yet, so nothing is priced here");
    expect(html).not.toContain("prices as each vendor publishes them");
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
    expect(html).toContain("prices as each vendor publishes them");
  });

  it("prints the lab's own clause behind a corrected weights seal", async () => {
    const corrected = await render("alibaba/qwen3.8-max");
    expect(corrected).toContain("open weights");
    expect(corrected).toContain("the official version based on Qwen3.8-2.4T-A95B");
    expect(corrected).toContain("https://huggingface.co/Qwen/Qwen3.8-2.4T-A95B");
    expect(corrected).toContain("read on 15 Dec 2026");

    const plain = await render("zhipuai/glm-5.3");
    expect(plain).not.toContain("weights source");
  });

  it("says when the printed figures come from a vendor page in another language", async () => {
    const mixed = await render("zhipuai/glm-5.4");
    expect(mixed).toContain("translated where the vendor page is not in English");
    expect(mixed).toContain("Translated from the vendor");

    const english = await render("alibaba/qwen3.7-max");
    expect(english).not.toContain("translated where the vendor page is not in English");
  });

  it("prints the lab's lifecycle notice with the date it announced", async () => {
    const scheduled = await render("alibaba/qwen3.5-plus");
    expect(scheduled).toContain("deprecated · ends 19 Jan 2027");
    expect(scheduled).toContain("Alibaba lists this model in its deprecation table for 19 Jan 2027");
    expect(scheduled).toContain("Our reading, not a quoted notice");
    expect(scheduled).toContain("https://help.aliyun.com/zh/model-studio/model-depreciation");

    const retired = await render("alibaba/qwen3-32b");
    expect(retired).toContain("retired · ends 10 Oct 2026");
    expect(retired).toContain("own page dates the removal");

    const active = await render("zhipuai/glm-5.3");
    expect(active).not.toContain("lifecycle source");
    expect(active).not.toContain("has announced the end");
  });

  it("never attributes a notice to a lab that published none", async () => {
    const absent = await render("minimax/MiniMax-M3.1-Flash-Preview");
    expect(absent).toContain("No notice names this model");
    expect(absent).toContain("Our reading, not a quoted notice");
    expect(absent).not.toContain("Their notice");

    const table = await render("alibaba/qwen3-32b");
    expect(table).toContain("own page dates the removal on 10 Oct 2026");
    expect(table).toContain("Our reading, not a quoted notice");
    expect(table).not.toContain("Their notice");

    const clause = await render("deepseek/deepseek-v4-flash");
    expect(clause).toContain("Their notice —");
    expect(clause).toContain("Retired by DeepSeek");
  });
});
