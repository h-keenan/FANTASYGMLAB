import { describe, expect, it } from "vitest";

import { NAV_SHEET_NO_LEAGUE_NOTE, navSheetGroups, navSheetNoLeagueNote, navSheetNoMatch, navSheetSearchCopy } from "@/lib/navSheet";

const rows = (...n: string[]) => n.map((label) => ({ label }));

describe("navSheetGroups", () => {
  it("lists league, tools, general, account inside a league, titled by the league name", () => {
    const g = navSheetGroups({ leagueName: "Revivalry", core: rows("Today"), tools: rows("Trade Hub"), general: rows("News"), account: rows("Account") });
    expect(g.map((x) => [x.id, x.title])).toEqual([["league", "Revivalry"], ["tools", "GM Tools"], ["general", "General"], ["account", "Account"]]);
  });
  it("drops the league groups outside a league and any empty group", () => {
    const g = navSheetGroups({ leagueName: null, core: rows("Today"), tools: rows("Trade Hub"), general: rows("News"), account: [] });
    expect(g.map((x) => x.id)).toEqual(["general"]);
  });
  it("falls back to League when the name is blank", () => {
    expect(navSheetGroups({ leagueName: "", core: rows("Today"), tools: [], general: [], account: [] })[0].title).toBe("League");
  });
  it("search copy and no-match text depend on having a league", () => {
    expect(navSheetSearchCopy(true).label).toMatch(/players/);
    expect(navSheetSearchCopy(false).label).not.toMatch(/players/);
    expect(navSheetNoMatch(false, " zz ")).toContain("“zz”");
  });
});

describe("navSheetGroups inside the Fantasy Sim", () => {
  it("puts the place's own group first, then General and Account, and never the real-league groups", () => {
    const g = navSheetGroups({ leagueName: "Revivalry", place: { title: "Fantasy Sim", rows: rows("Fantasy Sim home", "Leagues") }, core: rows("Today"), tools: rows("Trade Hub"), general: rows("News"), account: rows("Account") });
    expect(g.map((x) => [x.id, x.title])).toEqual([["place", "Fantasy Sim"], ["general", "General"], ["account", "Account"]]);
  });
  it("a place with no rows draws no group", () => {
    expect(navSheetGroups({ leagueName: null, place: { title: "Fantasy Sim", rows: [] }, core: [], tools: [], general: rows("News"), account: [] }).map((x) => x.id)).toEqual(["general"]);
  });
  it("the open-a-league note is only for a place with neither a league nor a Sim group", () => {
    expect(navSheetNoLeagueNote(false, false)).toBe(NAV_SHEET_NO_LEAGUE_NOTE);
    expect(navSheetNoLeagueNote(false, true)).toBeNull();
    expect(navSheetNoLeagueNote(true, false)).toBeNull();
  });
});

