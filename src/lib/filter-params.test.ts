import { describe, expect, it } from "vitest";
import { EMPTY, parseParams } from "./filter";

describe("parseParams validation", () => {
  it("drops unknown enum values instead of producing empty states and blank chips", () => {
    const parsed = parseParams(
      new URLSearchParams(
        "market=zzz,cn&type=nope,coding_plan&privacy=maybe,declared&reads=holo,image&view=bogus&ctx=-5,0,abc,128000",
      ),
    );

    expect(parsed).toEqual({
      ...EMPTY,
      market: ["cn"],
      types: ["coding_plan"],
      privacy: ["declared"],
      media: ["image"],
      ctx: [128000],
    });
  });

  it("keeps every valid enum value and quick view", () => {
    const parsed = parseParams(
      new URLSearchParams(
        "market=intl,cn&type=coding_plan,token_plan,api_plan,app_membership&privacy=declared,ambiguous,not_declared&reads=text,image,video,audio,pdf&view=video",
      ),
    );

    expect(parsed).toEqual({
      ...EMPTY,
      view: "video",
      market: ["intl", "cn"],
      types: ["coding_plan", "token_plan", "api_plan", "app_membership"],
      privacy: ["declared", "ambiguous", "not_declared"],
      media: ["video"],
    });
  });

  it("drops an unknown view so it does not stay in the URL", () => {
    const parsed = parseParams(new URLSearchParams("view=bogus"));

    expect(parsed.view).toBeNull();
    expect(parsed).toEqual(EMPTY);
  });

  it("does not treat inherited property names as valid views", () => {
    for (const view of ["constructor", "toString", "__proto__"]) {
      const parsed = parseParams(new URLSearchParams(`view=${view}`));

      expect(parsed.view).toBeNull();
      expect(parsed).toEqual(EMPTY);
    }
  });
});
