import { describe, expect, it } from "vitest";
import type { Entry } from "./catalog";
import { applyFilters, EMPTY, matches, parseParams, toggle, toParams } from "./filter";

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
  plans: 8,
  verified: 1,
  prices: ["$12.6/month"],
  markets: ["intl", "cn"],
  types: ["coding_plan"],
  privacy: ["not_declared"],
  ...over,
});

describe("filter", () => {
  it("matches search across name, lab and slug", () => {
    expect(matches(entry({}), { ...EMPTY, q: "glm" })).toBe(true);
    expect(matches(entry({}), { ...EMPTY, q: "zhipu" })).toBe(true);
    expect(matches(entry({}), { ...EMPTY, q: "kimi" })).toBe(false);
  });

  it("treats values inside a group as OR and groups as AND", () => {
    const e = entry({ inf: ["text", "image"], markets: ["cn"] });
    expect(matches(e, { ...EMPTY, market: ["intl", "cn"] })).toBe(true);
    expect(matches(e, { ...EMPTY, market: ["cn"], media: ["image"] })).toBe(true);
    expect(matches(e, { ...EMPTY, market: ["cn"], media: ["audio"] })).toBe(false);
    expect(matches(e, { ...EMPTY, weights: "closed" })).toBe(false);
  });

  it("filters a medium whether the model reads or produces it", () => {
    const e = entry({ inf: ["text"], out: ["image"] });
    expect(matches(e, { ...EMPTY, media: ["image"] })).toBe(true);
  });

  it("requires every context threshold and never counts a media model", () => {
    expect(matches(entry({ ctx: 200_000 }), { ...EMPTY, ctx: [128_000] })).toBe(true);
    expect(matches(entry({ ctx: 200_000 }), { ...EMPTY, ctx: [1_000_000] })).toBe(false);
    expect(matches(entry({ ctx: null, kind: "video_model" }), { ...EMPTY, ctx: [32_000] })).toBe(false);
  });

  it("only keeps priced listings when asked", () => {
    expect(matches(entry({ prices: [] }), { ...EMPTY, priced: true })).toBe(false);
    expect(matches(entry({ plans: 0 }), { ...EMPTY, hasPlan: true })).toBe(false);
  });

  it("round-trips the URL state", () => {
    const state = {
      ...EMPTY,
      view: "plans",
      q: "glm 5",
      labs: ["Zhipu AI"],
      weights: "open" as const,
      media: ["image"],
      ctx: [1_000_000],
      market: ["intl" as const],
      types: ["coding_plan" as const],
      privacy: ["declared" as const],
      priced: true,
      hasPlan: true,
    };
    expect(parseParams(toParams(state))).toEqual(state);
  });

  it("ignores unknown URL values instead of failing", () => {
    const parsed = parseParams(new URLSearchParams("weights=sideways&type=nonsense&priced=0"));
    expect(parsed.weights).toBe("all");
    expect(parsed.priced).toBe(false);
  });

  it("filters the whole list", () => {
    const list = [
      entry({}),
      entry({ slug: "kimi/k3", name: "Kimi K3", lab: "Moonshot AI", weights: "closed", plans: 0 }),
    ];
    expect(applyFilters(list, { ...EMPTY, weights: "closed" }).map((e) => e.slug)).toEqual(["kimi/k3"]);
  });

  it("toggles a facet value", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});
