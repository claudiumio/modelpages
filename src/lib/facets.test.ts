import { describe, expect, it } from "vitest";
import { entries, offersForModel } from "./catalog";
import { buildFacets, CTX_STEPS, ctxLabel } from "./entry";
import { applyFilters, EMPTY, type FilterState, parseParams, VIEWS } from "./filter";

// The lesson from the production review: a count printed somewhere and a result
// computed somewhere else drift apart as soon as they read the data differently.
// Every facet a visitor can click must equal the list that click produces.
const found = (state: FilterState) => applyFilters(entries, state).length;
const facets = buildFacets(entries);
// The default view is the models still in service, so a count and its list agree there.
const inService = entries.filter((e) => !e.lifecycle);

describe("context labels", () => {
  it("says millions and thousands the same way the tab and the chip read it", () => {
    expect(ctxLabel(1_000_000)).toBe("1M context and up");
    expect(ctxLabel(200_000)).toBe("200K context and up");
    expect(CTX_STEPS.map(([, label]) => label)).toEqual([
      "1M context and up",
      "200K context and up",
      "128K context and up",
      "32K context and up",
    ]);
  });
});

describe("facet counts against filter results", () => {
  it("has one model per facet value", () => {
    for (const [lab, n] of facets.labs) expect(found({ ...EMPTY, labs: [lab] }), `lab ${lab}`).toBe(n);
    for (const [media, n] of facets.media)
      expect(found({ ...EMPTY, media: [media] }), `media ${media}`).toBe(n);
    for (const [ctx, n] of facets.ctx) expect(found({ ...EMPTY, ctx: [ctx] }), `ctx ${ctx}`).toBe(n);
    for (const [market, n] of facets.market)
      expect(found({ ...EMPTY, market: [market] }), `market ${market}`).toBe(n);
    for (const [type, n] of facets.types) expect(found({ ...EMPTY, types: [type] }), `type ${type}`).toBe(n);
    for (const [privacy, n] of facets.privacy)
      expect(found({ ...EMPTY, privacy: [privacy] }), `privacy ${privacy}`).toBe(n);
    expect(found({ ...EMPTY, priced: true })).toBe(facets.priced);
  });

  it("combines market, kind and price on the same plan, read back from the catalog", () => {
    for (const [market] of facets.market)
      for (const [type] of facets.types)
        for (const priced of [false, true]) {
          const served = inService.filter((e) =>
            offersForModel(e.slug).some(
              (p) =>
                p.market === market &&
                p.plan_type === type &&
                (!priced || (p.collection_status === "verified" && p.tiers.some((t) => t.price.length > 0))),
            ),
          );
          expect(found({ ...EMPTY, market: [market], types: [type], priced }), `${market} ${type}`).toBe(
            served.length,
          );
        }
  });

  it("finds every model by its name, typed with hyphens or with spaces", () => {
    const all = { ...EMPTY, deprecated: true };
    for (const e of entries)
      for (const q of [e.name, e.name.replaceAll("-", " "), `${e.lab} ${e.name}`, e.slug])
        expect(applyFilters(entries, { ...all, q }), q).toContain(e);
  });

  it("counts the quick-view tabs the same way", () => {
    expect(found({ ...EMPTY, weights: "open" })).toBe(inService.filter((e) => e.weights === "open").length);
    expect(found({ ...EMPTY, weights: "closed" })).toBe(
      inService.filter((e) => e.weights === "closed").length,
    );
    expect(found({ ...EMPTY, hasPlan: true })).toBe(inService.filter((e) => e.plans > 0).length);
    expect(found({ ...EMPTY, ctx: [1_000_000] })).toBe(facets.ctx[0][1]);
  });

  it("counts the toggled-on view over every listing, deprecated included", () => {
    const all = { ...EMPTY, deprecated: true };
    expect(found(all)).toBe(entries.length);
    expect(found({ ...all, weights: "open" })).toBe(entries.filter((e) => e.weights === "open").length);
    expect(found(all) - found(EMPTY)).toBe(entries.length - inService.length);
  });

  it("filters a quick view exactly like the filters it stands for", () => {
    for (const view of Object.keys(VIEWS)) {
      const fromView = applyFilters(entries, parseParams(new URLSearchParams(`view=${view}`)));
      const fromFilters = applyFilters(entries, { ...EMPTY, ...VIEWS[view] });
      expect(
        fromView.map((e) => e.slug),
        `view ${view}`,
      ).toEqual(fromFilters.map((e) => e.slug));
    }
  });

  it("gives ?view=video the same result as ?reads=video", () => {
    const slugs = (query: string) =>
      applyFilters(entries, parseParams(new URLSearchParams(query))).map((e) => e.slug);
    expect(slugs("view=video")).toEqual(slugs("reads=video"));
    expect(slugs("view=video").length).toBeGreaterThan(0);
  });
});
