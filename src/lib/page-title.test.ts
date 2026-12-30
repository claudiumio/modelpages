import { describe, expect, it } from "vitest";
import { modelPageTitle } from "./page-title";

const model = (id: string, name: string, release_date?: string) => ({ id, name, release_date });

describe("model page titles", () => {
  it("keeps a unique name plain", () => {
    expect(
      modelPageTitle(model("lab/a", "Alpha", "2026-01-01"), [model("lab/a", "Alpha", "2026-01-01")]),
    ).toBe("Alpha — ModelPages");
  });

  it("adds the release day when two models share a name on different days", () => {
    const models = [
      model("lab/a", "Alpha", "2026-01-01"),
      model("lab/b", "Alpha", "2026-02-02"),
      model("lab/c", "Beta", "2026-01-01"),
    ];
    expect(modelPageTitle(models[1], models)).toBe("Alpha (2 Feb 2026) — ModelPages");
  });

  it("falls back to the id when the name and the release day both collide", () => {
    const models = [model("lab/a", "Alpha", "2026-01-01"), model("lab/b", "Alpha", "2026-01-01")];
    expect(modelPageTitle(models[0], models)).toBe("Alpha (lab/a) — ModelPages");
    expect(modelPageTitle(models[1], models)).toBe("Alpha (lab/b) — ModelPages");
  });
});
