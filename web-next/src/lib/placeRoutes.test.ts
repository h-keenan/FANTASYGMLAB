// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { placeKey, rememberPlacePage, type Place } from "./headerPlace";
import { barTabHref, homePathFor, landingPath, menuItemHref, placeForRoute, placeTabs, rememberedPageApplies, socialHref } from "./placeRoutes";

const q = (s = "") => new URLSearchParams(s);

describe("placeForRoute", () => {
  it.each<[string, string, Place]>([
    ["/dashboard/L1", "name=Corner%20Booth", { kind: "league", leagueId: "L1", leagueName: "Corner Booth" }],
    ["/my-team/L1", "", { kind: "league", leagueId: "L1", leagueName: "" }],
    ["/trade-history", "league=L1&name=X", { kind: "league", leagueId: "L1", leagueName: "X" }],
    ["/news", "league=L1", { kind: "league", leagueId: "L1", leagueName: "" }],
    ["/news", "", { kind: "all" }],
    ["/leagues", "", { kind: "all" }],
    ["/account", "", { kind: "all" }],
    ["/gm-game", "", { kind: "simHome", page: "home" }],
    ["/gm-game", "game=G1", { kind: "solo", gameId: "G1" }],
    ["/sim-leagues", "", { kind: "simHome", page: "leagues" }],
    ["/sim-leagues/leaderboard", "", { kind: "simHome", page: "leagues" }],
    ["/sim-leagues/profile/abc", "", { kind: "simHome", page: "leagues" }],
    ["/sim-lobby/K7QX2M", "", { kind: "simHome", page: "leagues" }],
    ["/friends", "", { kind: "all" }],
    ["/friends/add/abc", "", { kind: "all" }],
    ["/friends", "tab=chats&league=L1&name=X", { kind: "league", leagueId: "L1", leagueName: "X" }],
    ["/friends", "sim=home", { kind: "simHome", page: "friends" }],
    ["/friends", "sim=S1", { kind: "simLeague", id: "S1", section: "home" }],
    ["/sim-daily/leaderboard", "", { kind: "simHome", page: "daily" }],
    ["/sim-gauntlet", "", { kind: "simHome", page: "gauntlet" }],
    ["/sim-leagues/S1", "", { kind: "simLeague", id: "S1", section: "home" }],
    ["/sim-leagues/S1/lineup", "", { kind: "simLeague", id: "S1", section: "lineup" }],
    ["/sim-leagues/S1/league", "", { kind: "simLeague", id: "S1", section: "league" }],
    ["/sim-leagues/S1/commissioner", "", { kind: "simLeague", id: "S1", section: "commissioner" }],
  ])("%s ?%s", (path, search, place) => {
    expect(placeForRoute(path, q(search))).toEqual(place);
  });

  it("the router's league param wins, and a Sim path never reads as a real league", () => {
    expect(placeForRoute("/players/L1/P9", q(), "L1")).toMatchObject({ kind: "league", leagueId: "L1" });
    expect(placeForRoute("/sim-leagues/S1/trades", q("league=L1"))).toMatchObject({ kind: "simLeague", id: "S1" });
  });
});

describe("Social keeps the place you came from", () => {
  it("its address carries the place, and reading it back gives the same place", () => {
    const places: Place[] = [{ kind: "all" }, { kind: "league", leagueId: "L 1", leagueName: "Corner & Booth" }, { kind: "simHome", page: "daily" }, { kind: "simLeague", id: "S1", section: "trades" }];
    for (const place of places) {
      for (const tab of ["friends", "chats", "community"] as const) {
        const [path, search = ""] = socialHref(tab, place).split("?");
        expect(placeKey(placeForRoute(path, q(search)))).toBe(placeKey(place));
        expect(q(search).get("tab")).toBe(tab === "friends" ? null : tab);
      }
    }
    expect(socialHref("friends", { kind: "all" })).toBe("/friends");
  });
  it("switching back to a place never lands on Social", () => {
    const league: Place = { kind: "league", leagueId: "L1", leagueName: "X" };
    expect(rememberedPageApplies(league, "/friends?league=L1&name=X")).toBe(false);
  });
});

describe("places and pages", () => {
  const league: Place = { kind: "league", leagueId: "L1", leagueName: "Corner Booth" };
  it("each place opens its home", () => {
    expect(homePathFor({ kind: "all" })).toBe("/leagues");
    expect(homePathFor(league)).toBe("/dashboard/L1?name=Corner%20Booth");
    expect(homePathFor({ kind: "simHome", page: "friends" })).toBe("/gm-game");
    expect(homePathFor({ kind: "simLeague", id: "S 1", section: "chat" })).toBe("/sim-leagues/S%201");
    expect(homePathFor({ kind: "solo", gameId: "G1" })).toBe("/gm-game?game=G1");
  });

  it("a remembered page applies only to its own place, and a real league's name stays on the address", () => {
    expect(rememberedPageApplies(league, "/my-team/L1?name=Corner%20Booth")).toBe(true);
    expect(rememberedPageApplies(league, "/my-team/L2?name=Other")).toBe(false);
    expect(rememberedPageApplies(league, "/gm-game")).toBe(false);
    expect(rememberedPageApplies({ kind: "simHome", page: "home" }, "/sim-leagues")).toBe(true);
    expect(rememberedPageApplies({ kind: "simHome", page: "home" }, "/sim-leagues/S1")).toBe(false);
    expect(rememberedPageApplies({ kind: "simLeague", id: "S1", section: "home" }, "/sim-leagues/S1/trades")).toBe(true);
    expect(rememberedPageApplies({ kind: "simLeague", id: "S1", section: "home" }, "/sim-leagues/S2/trades")).toBe(false);
    expect(landingPath(league, "/waivers/L1")).toBe("/waivers/L1?name=Corner%20Booth");
    expect(landingPath(league, "/waivers/L1?name=Corner%20Booth")).toBe("/waivers/L1?name=Corner%20Booth");
  });

  it("falls back to the home when nothing is remembered or the page no longer applies", () => {
    expect(landingPath(league, null)).toBe("/dashboard/L1?name=Corner%20Booth");
    expect(landingPath(league, "/waivers/L9")).toBe("/dashboard/L1?name=Corner%20Booth");
    // An imported league has no Trade Hub: that remembered page is dropped.
    const espn: Place = { kind: "league", leagueId: "mfl:10015:2025", leagueName: "Imported" };
    expect(landingPath(espn, "/trade-hub/mfl%3A10015%3A2025")).toBe("/dashboard/mfl%3A10015%3A2025?name=Imported");
  });

  it("round trip: what is remembered in a place is where switching back lands", () => {
    let mem = rememberPlacePage({}, league, "/players/L1?name=Corner%20Booth");
    mem = rememberPlacePage(mem, { kind: "simLeague", id: "S1", section: "home" }, "/sim-leagues/S1/lineup");
    expect(mem[placeKey(league)]).toBe("/players/L1?name=Corner%20Booth");
    expect(landingPath({ kind: "simLeague", id: "S1", section: "home" }, mem["sim:S1"] ?? null)).toBe("/sim-leagues/S1/lineup");
  });
});

describe("the bar and side menu routes", () => {
  beforeEach(() => undefined);
  it("every bar tab but More is a link, and the Fantasy Sim bar goes where its labels say", () => {
    const home = { kind: "simHome", page: "home" } as const;
    expect(placeTabs(home).map((t) => [t.label, t.href])).toEqual([["Home", "/gm-game"], ["Leagues", "/sim-leagues"], ["More", undefined]]);
    expect(placeTabs({ kind: "all" }).map((t) => [t.label, t.href])).toEqual([["Leagues", "/leagues"], ["Moves", "/moves"], ["News", "/news"], ["More", undefined]]);
    expect(placeTabs({ kind: "simLeague", id: "S1", section: "home" }).map((t) => t.href)).toEqual(["/sim-leagues/S1", "/sim-leagues/S1/lineup", "/sim-leagues/S1/players", "/sim-leagues/S1/trades", undefined]);
    expect(barTabHref(home, "friends")).toBe("/gm-game");
  });
  it("the side menu items are real pages", () => {
    expect(menuItemHref({ kind: "simHome", page: "home" }, "gauntlet")).toBe("/sim-gauntlet");
    expect(menuItemHref({ kind: "simLeague", id: "S1", section: "home" }, "team")).toBe("/sim-leagues/S1/lineup");
    expect(menuItemHref({ kind: "simLeague", id: "S1", section: "home" }, "sim")).toBe("/gm-game");
  });
});
