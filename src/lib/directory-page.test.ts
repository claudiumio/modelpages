import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Directory from "../components/Directory";
import type { Entry } from "../lib/entry";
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

const renderPage = async (query: string) => {
  const container = await AstroContainer.create({
    renderers: [{ name: reactRenderer.name, ssr: reactRenderer }],
  });
  return container.renderToString(Page, {
    request: new Request(`https://modelpages.aeglelabs.dev/${query}`),
  });
};

const entry = (over: Partial<Entry>): Entry => ({
  slug: "zhipuai/glm-5.3",
  name: "GLM-5.3",
  lab: "Zhipu AI",
  kind: "llm",
  weights: "open",
  ctx: 1_000_000,
  inf: ["text"],
  out: ["text"],
  reasoning: true,
  tools: true,
  released: null,
  plans: 4,
  planNames: ["GLM Coding Plan"],
  verified: 1,
  prices: ["$12.6/month"],
  offers: [{ market: "intl", type: "coding_plan", privacy: "not_declared", priced: true }],
  lifecycle: null,
  ...over,
});

// Dates, names and plan counts are chosen so that each rule of the order is
// visible on its own: the two 10 February models tie on the date and differ by
// name, "Echo" carries a date that is not ISO, and no name order matches any
// date order.
const fixtures: Entry[] = [
  entry({ slug: "gamma/late", name: "Gamma", released: "2026-02-10", plans: 1 }),
  entry({ slug: "beta/mid", name: "Beta", released: "2026-02-10", plans: 6 }),
  entry({ slug: "alpha/early", name: "Alpha", released: "2025-11-03", plans: 3 }),
  entry({ slug: "delta/undated", name: "Delta", released: null, plans: 9 }),
  entry({ slug: "echo/broken", name: "Echo", released: "2026-13-99", plans: 2 }),
];

const counts = {
  models: fixtures.length,
  deprecated: 0,
  open: fixtures.length,
  closed: 0,
  plans: 4,
  verified: 4,
  withPlan: fixtures.length,
  updated: "1 January 2026",
};

const renderIsland = (initialSort?: "latest" | "subs" | "name") =>
  renderToStaticMarkup(createElement(Directory, { entries: fixtures, counts, initialSort }));

// React's server renderer separates text from expressions with comment marks.
const clean = (html: string) => html.replace(/<!--.*?-->/g, "");

const slugs = (html: string) =>
  [...clean(html).matchAll(/<a class="listing" href="\/models\/([^"]+)\/"/g)].map((m) => m[1]);

const names = (html: string) =>
  [...clean(html).matchAll(/<span class="model-name">([^<]+)<\/span>/g)].map((m) => m[1]);

const released = (html: string) => {
  const dates: Array<number | null> = [];
  for (const row of clean(html).split('<a class="listing" ').slice(1)) {
    const found = row.match(/released ([\w ]+?)<\/span>/);
    dates.push(found ? Date.parse(found[1]) : null);
  }
  return dates;
};

const subscriptions = (html: string) => {
  const counts: number[] = [];
  for (const row of clean(html).split('<a class="listing" ').slice(1)) {
    const found = row.match(/<b>(\d+)<\/b> subscription/);
    counts.push(found ? Number(found[1]) : 0);
  }
  return counts;
};

describe("directory page language", () => {
  it("tells a visitor without JavaScript what still works and embeds the site JSON-LD", async () => {
    const html = await render();
    expect(html).toContain("<noscript>");
    expect(html).toContain("Search, filters and sorting need JavaScript");
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    expect(JSON.parse(match?.[1] ?? "{}")).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "ModelPages",
      url: "https://modelpages.aeglelabs.dev/",
    });
  });

  it("renders the island without any non-English text", async () => {
    const html = await render();
    const line = html.split("\n").find((text) => CJK.test(text));
    expect(line).toBeUndefined();
  });

  it("prints the directory, so the island actually rendered", async () => {
    const html = await render();
    expect(html).toContain("Find the model.");
    expect(html).toContain("translated into English");
    expect(html).toContain(">Latest</button>");
    expect(html).toContain(">Subscriptions</button>");
    expect(html).toContain(">Name A–Z</button>");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Latest</);
  });
});

describe("directory page with a model nobody sells", () => {
  it("leads the latest order with the newest release", async () => {
    const html = await render();
    expect(slugs(html)[0]).toBe("inclusionai/ling-3.3-flash");
  });

  it("lists a model nobody sells with no subscription", async () => {
    const html = await render();
    const row = clean(html)
      .split('<a class="listing" ')
      .slice(1)
      .find((listing) => listing.includes('href="/models/meta/muse-glimmer-1.5-30b/"'));
    expect(row).toBeDefined();
    expect(row).toContain('<span class="model-name">Muse Glimmer 1.5</span>');
    expect(row).toContain("Meta");
    expect(row).toContain("no subscription");
    expect(row).toContain("no subscription serves it yet");
    expect(row).toContain("1,048,576");
    expect(row).toContain("released 18 Dec 2026");
    expect(row).toContain("open weights");
  });
});

describe("directory order", () => {
  it("leads with the newest release, ties by name, and leaves undated and broken dates last", () => {
    expect(slugs(renderIsland())).toEqual([
      "beta/mid",
      "gamma/late",
      "alpha/early",
      "delta/undated",
      "echo/broken",
    ]);
  });

  it("ranks by subscriptions, and by name, when the URL asks for it", () => {
    expect(slugs(renderIsland("subs"))).toEqual([
      "delta/undated",
      "beta/mid",
      "alpha/early",
      "echo/broken",
      "gamma/late",
    ]);
    expect(slugs(renderIsland("name"))).toEqual([
      "alpha/early",
      "beta/mid",
      "delta/undated",
      "echo/broken",
      "gamma/late",
    ]);
  });

  it("server-renders ?sort=name in A–Z order", async () => {
    const order = names(await renderPage("?sort=name"));
    expect(order.length).toBeGreaterThan(20);
    expect(order).toEqual([...order].sort((a, b) => a.localeCompare(b)));
  });

  it("server-renders ?sort=subs by subscription count", async () => {
    const order = subscriptions(await renderPage("?sort=subs"));
    expect(order.length).toBeGreaterThan(20);
    expect(order).toEqual([...order].sort((a, b) => b - a));
  });

  it("server-renders the newest release first when no sort is asked for", async () => {
    const html = await renderPage("");
    const dates = released(html);
    expect(dates[0]).not.toBeNull();
    const seen = dates.filter((d): d is number => d !== null);
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    expect(dates.slice(seen.length).every((d) => d === null)).toBe(true);
    expect(names(html)).not.toEqual(names(html).sort((a, b) => a.localeCompare(b)));
  });

  it("treats an unknown sort as the default and keeps the canonical clean", async () => {
    const html = await renderPage("?sort=sideways");
    const dates = released(html);
    expect(dates[0]).not.toBeNull();
    expect(html).toContain('<link rel="canonical" href="https://modelpages.aeglelabs.dev/');
    expect(html).toContain('property="og:url" content="https://modelpages.aeglelabs.dev/');
  });
});
