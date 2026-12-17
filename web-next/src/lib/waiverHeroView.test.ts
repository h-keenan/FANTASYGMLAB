import { describe, expect, it } from "vitest";

import { waiverHeroKicker, waiverHeroSub, waiverNeedTag, waiverWhyText } from "./waiverHeroView";

describe("waiverHeroView", () => {
  it("builds the sub line with age and no em-dash", () => {
    expect(waiverHeroSub({ position: "WR", team: "TM", age: 24 })).toBe("WR · TM · Age 24");
    expect(waiverHeroSub({ position: "RB", team: null, age: null })).toBe("RB");
  });
  it("returns the why whole, falling back to the fit reason", () => {
    const long = "3 teams need a WR and 2 of them have more FAAB than you, so a bid near the high end gives you the best shot at winning the claim without overpaying for a depth piece.";
    expect(waiverWhyText({ faab: { why: long } })).toBe(long);
    expect(waiverWhyText({ faab: { why: " " }, recommendation_reason: "Fits your WR2 hole" })).toBe("Fits your WR2 hole");
    expect(waiverWhyText({})).toBeNull();
  });
  it("tags needs with positive or accent, never a red tone", () => {
    expect(waiverNeedTag({ fills_need: true })?.tone).toBe("positive");
    expect(waiverNeedTag({ stash_for_need: true })?.tone).toBe("accent");
    expect(waiverNeedTag({})).toBeNull();
  });
  it("kicker switches for steals", () => {
    expect(waiverHeroKicker(true)).toBe("Steal available now");
    expect(waiverHeroKicker(false)).toBe("Best add for your roster");
  });
});
