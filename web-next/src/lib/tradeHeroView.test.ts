import { describe, expect, it } from "vitest";

import { tradeAssetSub, tradeBandTag, tradeEdgeText, tradeEdgeTone, tradeFullRationale, tradePartnerTag } from "./tradeHeroView";

describe("tradeHeroView", () => {
  it("formats the edge with a sign and no em-dash", () => {
    expect(tradeEdgeText(150)).toBe("+150");
    expect(tradeEdgeText(-1200)).toBe("-1,200");
    expect(tradeEdgeText(0)).toBe("Even");
  });
  it("is green when favourable and amber (never red) when not", () => {
    expect(tradeEdgeTone(150, "Favorable")).toBe("positive");
    expect(tradeEdgeTone(-300, "Slight Overpay")).toBe("caution");
    expect(tradeEdgeTone(40, "Major Overpay")).toBe("caution");
    expect(tradeEdgeTone(0)).toBe("neutral");
    expect(tradeBandTag("Major Overpay")).toEqual({ label: "Major overpay", tone: "caution" });
    expect(tradeBandTag("Favorable")?.tone).toBe("positive");
    expect(tradeBandTag("Fair")?.tone).toBe("neutral");
    expect(tradeBandTag("")).toBeNull();
  });
  it("returns the rationale whole", () => {
    const long = "Their team is rebuilding and needs a young RB. You have WR depth and need a starter at RB, which makes this a fit for both sides and keeps your window open for two more seasons.";
    expect(tradeFullRationale({ rationale: ` ${long} ` })).toBe(long);
    expect(tradeFullRationale({ rationale: " " })).toBeNull();
  });
  it("builds the sub line and partner tag", () => {
    expect(tradeAssetSub({ position: "WR", team: "TM", age: 24 })).toBe("WR · TM · Age 24");
    expect(tradePartnerTag({ partner_team_archetype_label: "Rebuilding" })).toEqual({ label: "Rebuilding", tone: "accent" });
    expect(tradePartnerTag({})).toBeNull();
  });
});
