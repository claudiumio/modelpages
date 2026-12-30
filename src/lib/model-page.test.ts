import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Page from "../pages/models/[...slug].astro";
import { catalog, offersForModel } from "./catalog";
import { privacyState } from "./entry";
import { fmtDateShort } from "./format";
import { quotaValue } from "./quotas";

const render = async (id: string, query = "") => {
  const model = catalog.models.find((m) => m.id === id);
  if (!model) throw new Error(`model ${id} is missing from the catalog`);
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    props: { model },
    request: new Request(`https://modelpages.aeglelabs.dev/models/${id}/${query}`),
  });
};

const esc = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

const expectedSummary = (planItem: (typeof catalog.plans)[number], modelId: string) => {
  const rest = planItem.tiers.slice(1);
  const quotaNotes = planItem.tiers.reduce(
    (count, tier) => count + tier.quotas.filter((quota) => quota.note).length,
    0,
  );
  const restrictions = planItem.tiers.reduce((count, tier) => count + tier.restrictions.length, 0);
  const terms = (planItem.plan_restrictions ?? []).length;
  const privacy = planItem.privacy_overrides?.find((o) => o.model_id === modelId) ?? planItem.privacy;
  const clauses = [privacy.trains_on_data, privacy.zdr].filter((claim) => claim.snippet.length > 0).length;
  const clients = planItem.compatible_clients.length;
  const parts = [
    rest.length > 0 && plural(rest.length, "tier detail"),
    quotaNotes > 0 && plural(quotaNotes, "quota note"),
    restrictions > 0 && plural(restrictions, "tier restriction"),
    terms > 0 && plural(terms, "vendor term"),
    clauses > 0 && plural(clauses, "privacy clause"),
    clients > 0 && plural(clients, "compatible client"),
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? `Full record: ${parts.join(", ")}` : "Full record";
};

const panelFor = (html: string, view: "grid" | "list") => {
  const marker = `class="offers-view offers-view--${view}"`;
  const start = html.indexOf(marker);
  if (start === -1) throw new Error(`offers ${view} panel is missing from the rendered page`);
  const tagStart = html.lastIndexOf("<", start);
  const tagEnd = html.indexOf(">", start);
  let depth = 1;
  const tag = html.slice(tagStart, tagEnd + 1).match(/^<(\w+)/)?.[1];
  if (!tag) throw new Error(`offers ${view} panel has no element tag`);
  const re = new RegExp(`<${tag}\\b|</${tag}>`, "g");
  re.lastIndex = tagEnd + 1;
  let match = re.exec(html);
  while (match && depth > 0) {
    if (match[0].startsWith("</")) depth -= 1;
    else depth += 1;
    if (depth > 0) match = re.exec(html);
  }
  if (!match) throw new Error(`offers ${view} panel is not closed`);
  return html.slice(tagEnd + 1, match.index);
};

const tileFor = (html: string, id: string) => {
  const marker = `id="plan-${id}"`;
  const at = html.indexOf(marker);
  if (at === -1) throw new Error(`tile ${id} is missing from the rendered page`);
  const start = html.lastIndexOf("<article", at);
  const end = html.indexOf("</article>", at);
  return html.slice(start, end + "</article>".length);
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

  it("serves the 17-22 December open-weight releases with their own facts", async () => {
    const cascade = await render("nvidia/nemotron-labs-cascade-3-30b-a3b");
    expect(cascade).toContain('mhead__count">0<');
    expect(cascade).toContain(
      "subscriptions serve this model. No tracked subscription serves this model yet.",
    );
    expect(cascade).toContain(
      "<strong>No plan we track serves Nemotron-Labs Cascade-3-30B-A3B.</strong> It is listed because it is open weight",
    );
    expect(cascade).toContain("released 18 Dec 2026");
    expect(cascade).toContain("1,048,576");
    expect(cascade).toContain("OpenMDW License Agreement, version 1.1");
    expect(cascade).toContain("https://huggingface.co/nvidia/Nemotron-Labs-Cascade-3-30B-A3B");

    const relic = await render("generalreasoning/relic-y2k-20b-chat");
    expect(relic).toContain('mhead__count">0<');
    expect(relic).toContain("No plan we track serves Relic-Y2K-20B-Chat.");
    expect(relic).toContain("released 17 Dec 2026");
    expect(relic).toContain("131,072");
    expect(relic).toContain("Apache License 2.0");

    const hydra = await render("perplexity/hydra-1-flash");
    expect(hydra).toContain('mhead__count">0<');
    expect(hydra).toContain("No tracked subscription serves this model yet.");
    expect(hydra).toContain("No plan we track serves Hydra 1 Flash.");
    expect(hydra).toContain("1,048,576");
    expect(hydra).toContain("32,768");
    expect(hydra).toContain("https://docs.perplexity.ai/docs/agent-api/models");

    for (const id of ["mistral/mistral-5-flash", "mistral/mistral-5-nano"]) {
      const html = await render(id);
      expect(html, id).toContain('mhead__count">2<');
      expect(html, id).not.toContain("No tracked subscription serves this model yet.");
      expect(html, id).toContain("1,048,576");
      expect(html, id).toContain("Mistral 5 Ecosystem Open-Weight License");
    }

    const intellect = await render("prime-intellect/intellect-4");
    expect(intellect).toContain('mhead__count">1<');
    expect(intellect).not.toContain("No tracked subscription serves this model yet.");
    expect(intellect).toContain("released 18 Dec 2026");
    expect(intellect).toContain("1,048,576");
    expect(intellect).toContain("https://huggingface.co/PrimeIntellect/INTELLECT-4");

    const deepseek = await render("deepseek/deepseek-v4.1-flash-1214");
    expect(deepseek).toContain("no separate Eco checkpoint");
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
    expect(retired).toContain("retired · ended 10 Oct 2026");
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

describe("model page metadata", () => {
  it("embeds JSON-LD for the model", async () => {
    const html = await render("zhipuai/glm-5.3");
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const data = JSON.parse(match?.[1] ?? "{}");
    expect(data).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "GLM-5.3",
      brand: { "@type": "Brand", name: "Zhipu AI" },
      url: "https://modelpages.aeglelabs.dev/models/zhipuai/glm-5.3/",
    });
  });
});

describe("model page offers views", () => {
  it("renders the compact bento as the only grid view and offers a grid/list selector", async () => {
    const html = await render("zhipuai/glm-5.3");
    expect(html).toContain('class="ct-grid"');
    expect(html).not.toContain("bento__tile");
    expect(html).not.toContain("bento__switch");
    expect(html).not.toContain(">Compact<");
    expect(html).not.toContain(">Comfortable<");
    expect(html).not.toContain('aria-label="Offers density"');
    expect(html).not.toContain('aria-label="Subscription layout"');
    expect(html).not.toContain("density=");
    expect(html).not.toContain("variant=");
    expect(html).toContain('class="viewtoggle" role="group" aria-label="Offers view"');
    expect(html).toContain(
      'data-view="grid" title="Show offers as a grid" aria-label="Grid" aria-pressed="true"',
    );
    expect(html).toContain(
      'data-view="list" title="Show offers as a list" aria-label="List" aria-pressed="false"',
    );
    expect(html).toContain('class="offers-view offers-view--grid"');
    expect(html).toContain('class="offers-view offers-view--list" hidden');
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    expect(ids.length).toBe(new Set(ids).size);
    const alibaba = tileFor(html, "alibaba-token-plan");
    expect(alibaba).toContain(
      "<summary>Full record: 3 tier details, 4 quota notes, 8 tier restrictions, 8 vendor terms, 11 compatible clients</summary>",
    );
    const commandCode = tileFor(html, "commandcode");
    expect(commandCode).toContain(
      "<summary>Full record: 4 tier details, 4 vendor terms, 2 privacy clauses, 4 compatible clients</summary>",
    );
    expect(alibaba).not.toContain("more tier");
  });

  it("ignores the old density and variant parameters", async () => {
    const comfortable = await render("zhipuai/glm-5.3", "?density=comfortable");
    const mosaic = await render("zhipuai/glm-5.3", "?variant=mosaic");
    expect(comfortable).toContain('class="ct-grid"');
    expect(comfortable).not.toContain("bento__tile");
    expect(comfortable).not.toContain(">Comfortable<");
    expect(mosaic).toContain('class="ct-grid"');
    expect(mosaic).not.toContain('data-variant="mosaic"');
    expect(mosaic).not.toContain(">Mosaic<");
  });

  it("renders the pending listings table with column headers and labels every aside", async () => {
    const html = await render("zhipuai/glm-5.3");

    expect(html).toContain('<table class="moretable">');
    expect(html).toMatch(/<table class="moretable">[\s\S]*?<th scope="col">Operator<\/th>/);
    expect(html).toMatch(/<tr class="moretable__row"/);
    expect(html).toContain('<aside class="mhead__aside" aria-label="Offers summary">');
    const privacyLabels = [...html.matchAll(/<aside class="offer__aside" aria-label="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(privacyLabels.length).toBeGreaterThan(1);
    expect(new Set(privacyLabels).size).toBe(privacyLabels.length);
  });

  it("omits the view selector when no offer serves the model", async () => {
    const html = await render("meta/muse-glimmer-1.5-30b");
    expect(html).not.toContain('class="viewtoggle"');
    expect(html).not.toContain('aria-label="Offers view"');
    expect(html).toContain("No plan we track serves Muse Glimmer 1.5.");
  });

  it("renders the current line layout in the list view with the same offers and full data", async () => {
    const id = "zhipuai/glm-5.3";
    const html = await render(id);
    const list = panelFor(html, "list");
    const model = catalog.models.find((m) => m.id === id);
    if (!model) throw new Error("model under test is missing");
    const plans = offersForModel(id);
    const verifiedPlans = plans.filter((p) => p.collection_status === "verified");
    const pendingPlans = plans.filter((p) => p.collection_status !== "verified");
    expect(verifiedPlans).toHaveLength(11);
    expect(pendingPlans).toHaveLength(4);

    for (const planItem of verifiedPlans) {
      expect(list).toContain(
        `<article class="offer" id="list-plan-${planItem.id}" data-plan-id="${planItem.id}">`,
      );
      expect(list).toContain(esc(planItem.operator));
      expect(list).toContain(esc(planItem.name));
      expect(list).toContain("Read line by line");
      expect(list).toContain("Serves <b>");
      expect(list).toContain(esc(model.name));
      expect(list).toContain(`/plans/${planItem.id}/`);
      expect(list).toContain(`Verified ${fmtDateShort(planItem.pricing_source?.verified_at ?? "")}`);
      const privacy = planItem.privacy_overrides?.find((o) => o.model_id === id) ?? planItem.privacy;
      if (planItem.pricing_source) {
        expect(list).toContain(esc(host(planItem.pricing_source.url)));
      }
      for (const tier of planItem.tiers) {
        for (const price of tier.price) expect(list).toContain(esc(price.as_published));
        for (const quota of tier.quotas) expect(list).toContain(esc(quotaValue(quota)));
      }
      for (const axis of ["trains_on_data", "zdr"] as const) {
        expect(list).toContain(privacyState(privacy[axis]).label);
      }
    }
    expect(list).toContain(`${pendingPlans.length} more listings, not read yet`);
    for (const planItem of pendingPlans) {
      expect(list).toContain(esc(planItem.operator));
      expect(list).toContain(esc(planItem.name));
      expect(list).toContain("moretable__row");
      expect(list).toContain(`id="list-plan-${planItem.id}" data-plan-id="${planItem.id}"`);
    }
    for (const planItem of verifiedPlans) {
      expect(list).toContain(`id="list-plan-${planItem.id}" data-plan-id="${planItem.id}"`);
    }
    expect(/[\p{Script=Han}]/u.test(list)).toBe(false);
  });

  it("keeps each panel to its own layout and preserves the pending treatments in list view", async () => {
    const glm = await render("zhipuai/glm-5.3");
    expect(panelFor(glm, "grid")).not.toContain('<article class="offer"');
    expect(panelFor(glm, "list")).not.toContain('class="ct-grid"');

    const deepseek = await render("deepseek/deepseek-v4.1-flash");
    const deepseekList = panelFor(deepseek, "list");
    expect(deepseekList).not.toContain("more listings, not read yet");
    expect(deepseekList).toContain('class="offer offer--pending"');
    expect(deepseekList).toContain("Not read yet");

    const glmList = panelFor(glm, "list");
    expect(glmList).toContain("4 more listings, not read yet");
    expect(glmList).not.toContain('class="offer offer--pending"');

    const seedList = panelFor(await render("bytedance-seed/seed-2.0-mini"), "list");
    expect(seedList).toContain('class="offer offer--pending"');
    expect(seedList).toContain("Listed because the vendor's model list serves Doubao-Seed-2.0-mini.");
  });

  it("renders a pending-only page as a compact solo card with its disclaimer", async () => {
    const html = await render("bytedance-seed/seed-2.0-mini");
    expect(html).toContain('class="ct ct--compact-solo ct--pending"');
    expect(html).toContain("Listed because the vendor's model list serves Doubao-Seed-2.0-mini.");
    expect(html).toContain("Not read yet");
    expect(html).toContain("Full record: 8 compatible clients");
    expect(html).not.toContain("Read line by line");
  });

  it("keeps every verified plan's rest and full record inside its compact tile", async () => {
    const id = "zhipuai/glm-5.3";
    const html = await render(id);
    const model = catalog.models.find((m) => m.id === id);
    if (!model) throw new Error("model under test is missing");
    const plans = offersForModel(id);
    expect(plans).toHaveLength(15);
    for (const planItem of plans) expect(html).toContain(`id="plan-${planItem.id}"`);

    for (const planItem of plans.filter((p) => p.collection_status === "verified")) {
      const tile = tileFor(html, planItem.id);
      const privacy = planItem.privacy_overrides?.find((o) => o.model_id === id) ?? planItem.privacy;
      const label = `${planItem.id}`;
      expect(tile, label).toContain(esc(planItem.operator));
      expect(tile, label).toContain(esc(planItem.name));
      expect(tile, label).toContain("Read line by line");
      expect(tile, label).toContain(`Serves <b>${esc(model.name)}</b> under this plan`);
      expect(tile, label).toContain(`/plans/${planItem.id}/`);
      expect(tile, label).toContain(`<summary>${expectedSummary(planItem, id)}</summary>`);
      expect(tile, label).not.toContain("more tier");
      expect(tile, label).not.toContain("Full sheet for");
      expect(tile.match(/Full sheet/g), label).toHaveLength(1);

      for (const tier of planItem.tiers) {
        expect(tile, `${label} tier ${tier.name}`).toContain(esc(tier.name));
        for (const price of tier.price) {
          expect(tile, `${label} price ${price.as_published}`).toContain(esc(price.as_published));
        }
        for (const quota of tier.quotas) {
          expect(tile, `${label} quota ${quota.limit_raw}`).toContain(esc(quotaValue(quota)));
          if (quota.note) expect(tile, `${label} quota note`).toContain(esc(quota.note));
        }
        for (const restriction of tier.restrictions) {
          expect(tile, `${label} restriction`).toContain(esc(restriction));
        }
        if (tier.price.length === 0) expect(tile, label).toContain("No price published");
        if (tier.quotas.length === 0) expect(tile, label).toContain("no quota published");
      }
      for (const term of planItem.plan_restrictions ?? []) {
        expect(tile, `${label} term`).toContain(esc(term));
      }
      for (const client of planItem.compatible_clients) {
        expect(tile, `${label} client ${client}`).toContain(esc(client));
      }
      for (const axis of ["trains_on_data", "zdr"] as const) {
        const claim = privacy[axis];
        const state = privacyState(claim);
        expect(tile, `${label} ${axis} state`).toContain(state.label);
        if (claim.snippet) {
          expect(tile, `${label} ${axis} clause`).toContain(esc(claim.snippet));
          expect(tile, `${label} ${axis} source`).toContain(esc(host(claim.source_url)));
          expect(tile, `${label} ${axis} read`).toContain(`read ${fmtDateShort(claim.verified_at)}`);
        }
        if (claim.note) expect(tile, `${label} ${axis} note`).toContain(esc(claim.note));
      }
      if (planItem.pricing_source) {
        expect(tile, label).toContain(esc(host(planItem.pricing_source.url)));
        expect(tile, label).toContain(`Verified ${fmtDateShort(planItem.pricing_source.verified_at)}`);
      }
    }

    expect(/[\p{Script=Han}]/u.test(html)).toBe(false);
  });

  it("keeps pending compact tiles free of price, quota and privacy claims", async () => {
    const id = "zhipuai/glm-5.3";
    const html = await render(id);
    const pending = offersForModel(id).filter((p) => p.collection_status !== "verified");
    expect(pending).toHaveLength(4);
    for (const planItem of pending) {
      const tile = tileFor(html, planItem.id);
      expect(tile, planItem.id).toContain("Not read yet");
      expect(tile, planItem.id).toContain(esc(planItem.operator));
      expect(tile, planItem.id).toContain(esc(planItem.name));
      expect(tile, planItem.id).toContain(esc(host(planItem.official_url)));
      expect(tile.match(/Official page/g), planItem.id).toHaveLength(1);
      for (const client of planItem.compatible_clients) {
        expect(tile, `${planItem.id} client`).toContain(esc(client));
      }
      expect(tile, planItem.id).not.toContain("Read line by line");
      expect(tile, planItem.id).not.toMatch(
        /price|\$|¥|CNY|quota|trains on prompts|zero data retention|retention|verified/i,
      );
    }
    expect(html.match(/Listed because the vendor's model list serves/g)).toHaveLength(1);
  });

  it("uses the model privacy override in the compact tile", async () => {
    const id = "reflection/beam-1.0-501b-a23b";
    const html = await render(id);
    const tile = tileFor(html, "opencode-go");
    const planItem = offersForModel(id).find((p) => p.id === "opencode-go");
    const override = planItem?.privacy_overrides?.find((o) => o.model_id === id);
    if (!planItem || !override) throw new Error("override fixture is missing");
    expect(tile).toContain(esc(override.trains_on_data.snippet));
    expect(tile).toContain(esc(override.zdr.snippet));
    expect(tile).not.toContain(esc(planItem.privacy.trains_on_data.snippet));
    expect(tile).toContain(privacyState(override.trains_on_data).label);
    expect(tile).toContain(privacyState(override.zdr).label);
  });
});
