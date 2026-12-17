import { describe, expect, it } from "vitest";

import { HERO_PHOTO_SIZE, HERO_TILE_CAPTIONS, heroRankLine } from "./playerHeroView";

describe("playerHeroView", () => {
  it("keeps the photo small and the captions sentence case", () => {
    expect(HERO_PHOTO_SIZE).toBe(96);
    for (const caption of Object.values(HERO_TILE_CAPTIONS)) expect(caption).not.toBe(caption.toUpperCase());
  });
  it("builds the rank line and drops missing parts", () => {
    expect(heroRankLine({ position: "rb", overallRank: 12, positionRank: 4 })).toBe("Overall #12 · RB4");
    expect(heroRankLine({ position: "RB", positionRank: 4 })).toBe("RB4");
    expect(heroRankLine({})).toBe("");
    expect(heroRankLine({ overallRank: 12 })).toBe("Overall #12");
  });
});
