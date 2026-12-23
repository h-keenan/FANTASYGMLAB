import { describe, expect, it } from "vitest";

import { WAIVER_ROW_COPY, waiverHeroKicker, waiverHeroSub, waiverNeedTag, waiverPositionChipLabel, waiverRowSub, waiverSheetTitle, waiverWhyText } from "./waiverHeroView";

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

describe("waiver row copy", () => {
  it("builds the row sub line with injury and context, defaults the team, and never uses an em-dash", () => {
    expect(waiverRowSub({ position: "WR", team: "CIN", injuryLabel: "Questionable", context: "vs DAL" })).toBe("WR · CIN · Questionable · vs DAL");
    expect(waiverRowSub({ position: "RB", team: null })).toBe("RB · FA");
    for (const text of [...Object.values(WAIVER_ROW_COPY), waiverRowSub({ position: "WR", team: "CIN" })]) expect(text).not.toContain("\u2014");
  });
  it("labels the Any position chip and names the sheet", () => {
    expect(waiverPositionChipLabel("ALL")).toBe("Any");
    expect(waiverPositionChipLabel("TE")).toBe("TE");
    expect(waiverSheetTitle("  ")).toBe("Player");
    expect(waiverSheetTitle("J. Chase")).toBe("J. Chase");
  });
});
