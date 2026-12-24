import { describe, expect, it } from "vitest";
import { buildFacets, type Entry } from "./entry";
import { applyFilters, EMPTY, isFiltered, matches, parseParams, toggle, toParams } from "./filter";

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
  planNames: ["GLM Coding Plan"],
  verified: 1,
  prices: ["$12.6/month"],
  offers: [
    { market: "intl", type: "coding_plan", privacy: "not_declared", priced: true },
    { market: "cn", type: "coding_plan", privacy: "not_declared", priced: true },
  ],
  lifecycle: null,
  ...over,
});

describe("filter", () => {
  it("matches search across name, lab, slug and the plans that serve it", () => {
    expect(matches(entry({}), { ...EMPTY, q: "glm" })).toBe(true);
    expect(matches(entry({}), { ...EMPTY, q: "zhipu" })).toBe(true);
    expect(matches(entry({}), { ...EMPTY, q: "coding plan" })).toBe(true);
    expect(matches(entry({}), { ...EMPTY, q: "kimi" })).toBe(false);
  });

  it("reads the query as words, with a hyphen as a space", () => {
    const minimax = entry({ slug: "minimax/minimax-m4", name: "MiniMax-M4", lab: "MiniMax" });
    for (const q of ["minimax m4", "minimax-m4", "MiniMax-M4", " m4  minimax ", "minimax/minimax-m4"])
      expect(matches(minimax, { ...EMPTY, q }), q).toBe(true);
    for (const q of ["glm ", "zhipu glm", "glm 5", "glm-5.3", "glm coding"])
      expect(matches(entry({}), { ...EMPTY, q }), q).toBe(true);
    expect(matches(minimax, { ...EMPTY, q: "minimax m5" })).toBe(false);
  });

  it("does not take the end of a version for its number", () => {
    const old = entry({ slug: "zhipuai/glm-4.5", name: "GLM-4.5" });
    expect(matches(old, { ...EMPTY, q: "glm-5" })).toBe(false);
    expect(matches(old, { ...EMPTY, q: "glm 4.5" })).toBe(true);
    expect(matches(entry({ slug: "alibaba/qwen3.6", name: "Qwen3.6" }), { ...EMPTY, q: "3.6" })).toBe(true);
  });

  it("does not mix a word of the model with a word of a plan's name", () => {
    const flash = entry({
      slug: "deepseek/deepseek-v4-flash",
      name: "DeepSeek V4 Flash",
      planNames: ["Acme Pro"],
    });
    expect(matches(flash, { ...EMPTY, q: "deepseek v4 pro" })).toBe(false);
    expect(matches(flash, { ...EMPTY, q: "acme pro" })).toBe(true);
  });

  it("asks one plan to answer every plan filter", () => {
    const e = entry({
      offers: [
        { market: "cn", type: "coding_plan", privacy: "declared", priced: false },
        { market: "intl", type: "app_membership", privacy: null, priced: true },
      ],
    });
    expect(matches(e, { ...EMPTY, market: ["cn"], types: ["coding_plan"] })).toBe(true);
    expect(matches(e, { ...EMPTY, market: ["cn"], types: ["app_membership"] })).toBe(false);
    expect(matches(e, { ...EMPTY, market: ["cn"], priced: true })).toBe(false);
    expect(matches(e, { ...EMPTY, market: ["intl"], privacy: ["declared"] })).toBe(false);
    expect(matches(e, { ...EMPTY, market: ["intl"], types: ["app_membership"], priced: true })).toBe(true);
  });

  it("applies the filters a quick view stands for", () => {
    expect(parseParams(new URLSearchParams("view=video"))).toEqual({
      ...EMPTY,
      view: "video",
      media: ["video"],
    });
    expect(parseParams(new URLSearchParams("view=open"))).toEqual({
      ...EMPTY,
      view: "open",
      weights: "open",
    });
  });

  it("treats values inside a group as OR and groups as AND", () => {
    const e = entry({
      inf: ["text", "image"],
      offers: [{ market: "cn", type: "coding_plan", privacy: null, priced: false }],
    });
    expect(matches(e, { ...EMPTY, market: ["intl", "cn"] })).toBe(true);
    expect(matches(e, { ...EMPTY, market: ["cn"], media: ["image"] })).toBe(true);
    expect(matches(e, { ...EMPTY, market: ["cn"], media: ["audio"] })).toBe(false);
    expect(matches(e, { ...EMPTY, weights: "closed" })).toBe(false);
  });

  it("counts only the media a model reads, never the ones it produces", () => {
    const e = entry({ inf: ["text"], out: ["image"] });
    expect(matches(e, { ...EMPTY, media: ["text"] })).toBe(true);
    expect(matches(e, { ...EMPTY, media: ["image"] })).toBe(false);
  });

  it("requires every context threshold and never counts a media model", () => {
    expect(matches(entry({ ctx: 200_000 }), { ...EMPTY, ctx: [128_000] })).toBe(true);
    expect(matches(entry({ ctx: 200_000 }), { ...EMPTY, ctx: [1_000_000] })).toBe(false);
    expect(matches(entry({ ctx: null, kind: "video_model" }), { ...EMPTY, ctx: [32_000] })).toBe(false);
  });

  it("only keeps priced listings when asked", () => {
    expect(
      matches(entry({ offers: [{ market: "intl", type: "coding_plan", privacy: null, priced: false }] }), {
        ...EMPTY,
        priced: true,
      }),
    ).toBe(false);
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

  it("keeps a deprecated or retired model out of the default view", () => {
    const deprecated = entry({
      lifecycle: { status: "deprecated", endsOn: "2027-01-19", origin: "vendor_notice" },
    });
    const retired = entry({
      slug: "xiaomi/mimo-v2.5",
      lifecycle: { status: "retired", endsOn: "2026-10-21", origin: "vendor_notice" },
    });
    expect(matches(deprecated, EMPTY)).toBe(false);
    expect(matches(retired, EMPTY)).toBe(false);
    expect(matches(entry({}), EMPTY)).toBe(true);
    expect(matches(deprecated, { ...EMPTY, deprecated: true })).toBe(true);
    expect(matches(retired, { ...EMPTY, deprecated: true })).toBe(true);
  });

  it("takes the toggle from the URL and keeps it through a round trip", () => {
    expect(parseParams(new URLSearchParams("deprecated=1")).deprecated).toBe(true);
    expect(parseParams(new URLSearchParams("")).deprecated).toBe(false);
    expect(parseParams(toParams({ ...EMPTY, deprecated: true })).deprecated).toBe(true);
  });

  it("hides deprecated listings from every other filter until the toggle is on", () => {
    const list = [
      entry({}),
      entry({
        slug: "alibaba/qwen3-32b",
        name: "Qwen3 32B",
        lifecycle: { status: "retired", endsOn: "2026-10-10", origin: "inferred" },
      }),
    ];
    expect(applyFilters(list, EMPTY).map((e) => e.slug)).toEqual(["zhipuai/glm-5.3"]);
    expect(applyFilters(list, { ...EMPTY, q: "qwen" }).map((e) => e.slug)).toEqual([]);
    expect(applyFilters(list, { ...EMPTY, q: "qwen", deprecated: true }).map((e) => e.slug)).toEqual([
      "alibaba/qwen3-32b",
    ]);
    expect(isFiltered({ ...EMPTY, deprecated: true })).toBe(true);
  });

  it("counts only the models still in service in the facets", () => {
    const list = [
      entry({}),
      entry({
        slug: "alibaba/qwen3-32b",
        lab: "Alibaba",
        lifecycle: { status: "retired", endsOn: "2026-10-10", origin: "inferred" },
      }),
    ];
    expect(buildFacets(list).labs).toEqual([["Zhipu AI", 1]]);
    expect(list.filter((e) => !e.lifecycle)).toHaveLength(1);
  });

  it("toggles a facet value", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});
