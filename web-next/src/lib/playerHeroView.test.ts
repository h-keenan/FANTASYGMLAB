import { describe, expect, it } from "vitest";

import { bioRows, HERO_PHOTO_SIZE, HERO_TILE_CAPTIONS, heroRankLine, leagueActionLayout } from "./playerHeroView";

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
  it("lists only the bio facts that have a value, in order", () => {
    const rows = bioRows({ years_in_league: "5 years", draft_capital: "", college: "LSU", height: "6'0\"", weight: null, bye_week: "Week 12", contract_status: undefined });
    expect(rows).toEqual([
      { label: "Experience", value: "5 years" },
      { label: "College", value: "LSU" },
      { label: "Height", value: "6'0\"" },
      { label: "Bye week", value: "Week 12" },
    ]);
  });
  it("picks one primary league action and never makes the Watchlist toggle primary", () => {
    expect(leagueActionLayout(["build_offer", "add_to_trade", "watch"])).toEqual({ primary: "build_offer", secondary: ["add_to_trade", "watch"] });
    expect(leagueActionLayout(["find_trades"])).toEqual({ primary: "find_trades", secondary: [] });
    expect(leagueActionLayout(["watch"])).toEqual({ primary: null, secondary: ["watch"] });
    expect(leagueActionLayout([])).toEqual({ primary: null, secondary: [] });
  });
});
