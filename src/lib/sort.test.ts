import { describe, expect, it } from "vitest";
import type { Entry } from "./entry";
import { DEFAULT_SORT, parseSort, sortEntries, sortParam } from "./sort";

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

const list = [
  entry({ slug: "zhipuai/glm-5.3", name: "GLM-5.3", released: "2026-11-20", plans: 13 }),
  entry({ slug: "moonshotai/kimi-k3", name: "Kimi K3", released: "2026-12-09", plans: 10 }),
  entry({ slug: "xiaomi/mimo-v2.6", name: "MiMo-V2.6", released: "2026-12", plans: 9 }),
  entry({ slug: "alibaba/qwen3", name: "Qwen3", released: null, plans: 2 }),
  entry({ slug: "deepseek/v4", name: "DeepSeek V4", released: "2026-11-20", plans: 7 }),
];

const slugs = (mode: Parameters<typeof sortEntries>[1]) => sortEntries(list, mode).map((e) => e.slug);

describe("sort", () => {
  it("defaults to the latest releases, and keeps the default out of the URL", () => {
    expect(DEFAULT_SORT).toBe("latest");
    expect(parseSort(null)).toBe("latest");
    expect(parseSort("")).toBe("latest");
    expect(parseSort("sideways")).toBe("latest");
    expect(parseSort("subs")).toBe("subs");
    expect(parseSort("name")).toBe("name");
    expect(sortParam("latest")).toBeNull();
    expect(sortParam("subs")).toBe("subs");
    expect(sortParam("name")).toBe("name");
  });

  it("leads with the newest release, then the month-only one, and puts the undated last", () => {
    expect(slugs("latest")).toEqual([
      "moonshotai/kimi-k3",
      "xiaomi/mimo-v2.6",
      "deepseek/v4",
      "zhipuai/glm-5.3",
      "alibaba/qwen3",
    ]);
  });

  it("breaks a release tie by name and leaves the input untouched", () => {
    const before = list.map((e) => e.slug);
    expect(slugs("latest").slice(2, 4)).toEqual(["deepseek/v4", "zhipuai/glm-5.3"]);
    expect(list.map((e) => e.slug)).toEqual(before);
  });

  it("places a month-only release below every dated model of that month", () => {
    const month = [
      entry({ slug: "alibaba/qwen3-next", name: "Qwen3 Next", released: "2025-09" }),
      entry({ slug: "moonshotai/kimi-k2", name: "Kimi K2", released: "2025-09-05" }),
      entry({ slug: "zhipuai/glm-4.6", name: "GLM-4.6", released: "2025-09-30" }),
    ];
    expect(sortEntries(month, "latest").map((e) => e.slug)).toEqual([
      "zhipuai/glm-4.6",
      "moonshotai/kimi-k2",
      "alibaba/qwen3-next",
    ]);
  });

  it("puts a date that is not ISO with the undated, whatever the string looks like", () => {
    const broken = [
      entry({ slug: "a/broken", name: "Alpha", released: "2026-13-99" }),
      entry({ slug: "b/broken", name: "Bravo", released: "abc" }),
      entry({ slug: "c/broken", name: "Charlie", released: "2026-1-1" }),
      entry({ slug: "d/real", name: "Delta", released: "2026-01-05" }),
      entry({ slug: "e/undated", name: "Echo", released: null }),
    ];
    expect(sortEntries(broken, "latest").map((e) => e.slug)).toEqual([
      "d/real",
      "a/broken",
      "b/broken",
      "c/broken",
      "e/undated",
    ]);
  });

  it("keeps most subscriptions first, and name A–Z", () => {
    expect(slugs("subs")).toEqual([
      "zhipuai/glm-5.3",
      "moonshotai/kimi-k3",
      "xiaomi/mimo-v2.6",
      "deepseek/v4",
      "alibaba/qwen3",
    ]);
    expect(slugs("name")).toEqual([
      "deepseek/v4",
      "zhipuai/glm-5.3",
      "moonshotai/kimi-k3",
      "xiaomi/mimo-v2.6",
      "alibaba/qwen3",
    ]);
  });
});
