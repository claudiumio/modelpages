import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/plans/[slug].astro";

const CJK = /[\p{Script=Han}]/u;

const render = async (slug: string) => {
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    params: { slug },
    request: new Request(`https://modelpages.aeglelabs.dev/plans/${slug}/`),
  });
};

describe("plan page metadata", () => {
  it("embeds JSON-LD for the subscription", async () => {
    const html = await render("zai-coding-plan");
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const data = JSON.parse(match?.[1] ?? "{}");
    expect(data).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Z.AI Coding Plan",
      brand: { "@type": "Brand", name: "Z.ai" },
      url: "https://modelpages.aeglelabs.dev/plans/zai-coding-plan/",
    });
  });
});

describe("plan page table semantics", () => {
  it("renders the tiers as a table with column and row headers", async () => {
    const html = await render("zai-coding-plan");

    expect(html).toContain('<table class="plan-table__table">');
    expect(html).toMatch(/<th scope="col" class="plan-table__cell">Tier<\/th>/);
    expect(html).toMatch(/<th scope="row" class="plan-table__cell">/);
    expect(html).toContain('<aside class="mhead__aside" aria-label="Plan summary">');
    expect(html).toContain('<aside class="plan-aside" aria-label="Privacy terms">');
  });
});

describe("plan page language", () => {
  const chinesePages = [
    "zhipuai-coding-plan",
    "tencent-token-plan",
    "minimax-cn-coding-plan",
    "kuae-cloud-coding-plan",
    "alibaba-coding-plan-cn",
    "stepfun-step-plan",
  ];

  it.each(chinesePages)("renders %s in English only", async (slug) => {
    const html = await render(slug);
    const line = html.split("\n").find((text) => CJK.test(text));
    expect(line).toBeUndefined();
  });

  it("says the tier table and the terms are translations", async () => {
    const html = await render("tencent-token-plan");
    expect(html).toContain("Tiers, as the vendor publishes them, in English");
    expect(html).toContain("One price per tier, translated from the vendor");
    expect(html).toContain("the original terms are kept in the dataset");
  });

  it("prints a billing cycle window as words on the MiniMax plan", async () => {
    const html = await render("minimax-cn-coding-plan");
    expect(html).toContain("billing cycle: 1× (baseline)");
    expect(html).not.toContain("billing_cycle:");
  });

  it("labels every billing period cell so the table stacks on phones", async () => {
    const html = await render("opencode-go");
    expect(html).toContain("--plan-cols: 3");
    expect(html).toContain('data-period="Per month"');
    expect(html).toContain('data-period="Per quarter"');
    expect(html).toContain('data-period="Per year"');
    expect(html).not.toContain("plan-scrollhint");
  });

  it("breaks a long provider URL at its slashes, not inside the digits", async () => {
    const html = await render("tencent-token-plan");
    expect(html).toContain("cloud.tencent.com/<wbr>document/<wbr>product/<wbr>1823/<wbr>130060");
  });

  it("keeps the literal wording on a plan read in English", async () => {
    const html = await render("zai-coding-plan");
    expect(html).toContain("Tiers, as printed");
    expect(html).not.toContain("translated from the vendor");
  });

  it("prints the double-rate models on the plan that charges them", async () => {
    const html = await render("nano-gpt");
    expect(html).toContain(
      "Twenty models use the input allowance at double rate (2x): Amazon Ergo 1.0, DeepSeek Latest",
    );
    expect(html).toContain("Tencent Hy4");
  });

  it("marks a model the lab is retiring on the line that serves it", async () => {
    const html = await render("alibaba-coding-plan");
    expect(html).toContain("qwen3.5-plus");
    expect(html).toContain("deprecated · ends 19 Jan 2027");
    expect(html).toContain("3 of them are retired or on the way out, and marked below");

    const retired = await render("nano-gpt");
    expect(retired).toContain("retired · ended 10 Oct 2026");
    expect(retired).not.toContain("retired · ends 10 Oct 2026");
  });

  it("marks nothing on a plan whose models are all in service", async () => {
    const html = await render("zai-coding-plan");
    expect(html).not.toContain("ends 19 Jan 2027");
    expect(html).not.toContain("on the way out");
  });
});
