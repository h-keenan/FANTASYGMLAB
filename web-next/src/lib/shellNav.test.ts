import { describe, expect, it } from "vitest";

import { shellActiveTab, shellBarVisible, shellNavEnabled, shellNavQueryToStore, shellLeagueContext, shellParent, shellTabs } from "./shellNav";

describe("shellNavEnabled (feature flag)", () => {
  it("defaults to on for everyone signed in (UI pass 5 D4)", () => {
    expect(shellNavEnabled({ isFounder: true })).toBe(true);
    expect(shellNavEnabled({ isFounder: false })).toBe(true);
  });
  it("env founder keeps the staged rollout, env off is the kill switch", () => {
    expect(shellNavEnabled({ isFounder: false, env: "founder" })).toBe(false);
    expect(shellNavEnabled({ isFounder: true, env: "founder" })).toBe(true);
    expect(shellNavEnabled({ isFounder: false, env: "off" })).toBe(false);
  });
  it("?nav=bottom turns it on for anyone and ?nav=off turns it off for the founder", () => {
    expect(shellNavEnabled({ isFounder: false, queryNav: "bottom" })).toBe(true);
    expect(shellNavEnabled({ isFounder: true, queryNav: "off" })).toBe(false);
  });
  it("a remembered choice beats the default; the query beats the remembered choice", () => {
    expect(shellNavEnabled({ isFounder: false, stored: "bottom" })).toBe(true);
    expect(shellNavEnabled({ isFounder: true, stored: "off" })).toBe(false);
    expect(shellNavEnabled({ isFounder: true, stored: "off", queryNav: "bottom" })).toBe(true);
  });
  it("env on opens it to everyone, env off is a kill switch nothing overrides", () => {
    expect(shellNavEnabled({ isFounder: false, env: "on" })).toBe(true);
    expect(shellNavEnabled({ isFounder: true, env: "off", queryNav: "bottom", stored: "bottom" })).toBe(false);
  });
  it("only real choices are remembered", () => {
    expect(shellNavQueryToStore("bottom")).toBe("bottom");
    expect(shellNavQueryToStore("off")).toBe("off");
    expect(shellNavQueryToStore("x")).toBeNull();
    expect(shellNavQueryToStore(null)).toBeNull();
  });
});

describe("shellTabs", () => {
  it("is Today / Team / Trades / League / More inside a league, with the league in every link", () => {
    const tabs = shellTabs({ leagueId: "L1", leagueName: "My League" });
    expect(tabs.map((t) => t.label)).toEqual(["Today", "Team", "Trades", "League", "More"]);
    expect(tabs[0].href).toBe("/dashboard/L1?name=My%20League");
    expect(tabs[4].href).toBeUndefined();
  });
  it("Trades opens Grade a trade for an imported league, never the 'Not available' page", () => {
    const ctx = { leagueId: "mfl:10015:2025", leagueName: "L" };
    expect(shellTabs(ctx).find((t) => t.key === "trades")?.href).toBe("/trade-analyzer/mfl%3A10015%3A2025?name=L");
    expect(shellTabs({ leagueId: "L1", leagueName: "L" }).find((t) => t.key === "trades")?.href).toBe("/trade-hub/L1?name=L");
    // It is that league's Trades root, so it has no Back into a closed page.
    expect(shellParent("/trade-analyzer/mfl%3A10015%3A2025", ctx)).toBeNull();
    expect(shellParent("/trade-history", ctx)?.href).toBe("/trade-analyzer/mfl%3A10015%3A2025?name=L");
  });
  it("is Leagues / Moves / News / More outside a league (Fantasy Sim has its own bar, lib/headerPlace.ts)", () => {
    expect(shellTabs({ leagueId: null, leagueName: "" }).map((t) => t.label)).toEqual(["Leagues", "Moves", "News", "More"]);
  });
});

describe("route to tab mapping", () => {
  it.each([
    ["/dashboard/L1", "today"],
    ["/alerts/L1", "today"],
    ["/my-team/L1", "team"],
    ["/waivers/L1", "team"],
    ["/players/L1", "team"],
    ["/gm-plan/L1", "team"],
    ["/trade-hub/L1", "trades"],
    ["/trade-analyzer/L1", "trades"],
    ["/league-rankings/L1", "league"],
    ["/games/L1", "league"],
    ["/account", "more"],
  ])("%s lights %s inside a league", (path, tab) => {
    expect(shellActiveTab(path, path !== "/account")).toBe(tab);
  });
  it("maps the league-less pages", () => {
    expect(shellActiveTab("/", false)).toBe("home");
    expect(shellActiveTab("/portfolio", false)).toBe("home");
    expect(shellActiveTab("/leagues", false)).toBe("home");
    expect(shellActiveTab("/gm-game", false)).toBe("sim");
    expect(shellActiveTab("/sim-leagues/r1/lineup", false)).toBe("sim");
    expect(shellActiveTab("/sim-leagues/r1/commissioner", false)).toBe("sim");
    expect(shellActiveTab("/sim-leagues/r1/trades", false)).toBe("sim");
    expect(shellActiveTab("/sim-leagues/leaderboard", false)).toBe("sim");
    expect(shellActiveTab("/sim-leagues/profile/abc", false)).toBe("sim");
    expect(shellActiveTab("/sim-lobby", false)).toBe("sim");
    expect(shellActiveTab("/news", false)).toBe("news");
    expect(shellActiveTab("/premium", false)).toBe("more");
  });
});

describe("shellBarVisible", () => {
  const base = { enabled: true, signedIn: true, pathname: "/dashboard/L1" };
  it("shows on a signed-in page with the flag on", () => expect(shellBarVisible(base)).toBe(true));
  it("hides when off, signed out, on the onboarding root, or in the game (it owns its chrome)", () => {
    expect(shellBarVisible({ ...base, enabled: false })).toBe(false);
    expect(shellBarVisible({ ...base, signedIn: false })).toBe(false);
    expect(shellBarVisible({ ...base, pathname: "/" })).toBe(false);
    expect(shellBarVisible({ ...base, pathname: "/gm-game" })).toBe(false);
  });
  it("shows on the Fantasy Sim hub/setup, which draw no bottom stack of their own (regression: footer missing)", () => {
    expect(shellBarVisible({ ...base, pathname: "/gm-game", gameStackShown: false })).toBe(true);
    expect(shellBarVisible({ ...base, pathname: "/gm-game", gameStackShown: true })).toBe(false);
  });
});

describe("shellParent (back label)", () => {
  const ctx = { leagueId: "L1", leagueName: "My League" };
  it("Learn with a Sim code goes to that league, not a real league", () => {
    const fromUrl = shellLeagueContext(null, new URLSearchParams("league=ABCD"), "Unnamed", "/learn/lineups");
    expect(fromUrl).toMatchObject({ leagueId: null, simCode: "ABCD" });
    expect(shellParent("/learn/lineups", fromUrl)).toEqual({ label: "League", href: "/sim-lobby/ABCD" });
    expect(shellLeagueContext(null, new URLSearchParams("league=L1"), "Unnamed", "/trade-history").leagueId).toBe("L1");
    expect(shellParent("/learn/lineups", { leagueId: null, leagueName: "" })).toEqual({ label: "Your leagues", href: "/" });
  });
  it("friends and join pages have parents", () => {
    const c = { leagueId: null, leagueName: "" };
    expect(shellParent("/friends/ABCD", c)).toEqual({ label: "Social", href: "/friends" });
    expect(shellParent("/friends/ABCD/invite", c)).toEqual({ label: "League", href: "/sim-lobby/ABCD" });
    expect(shellParent("/join/ABCD", c)).toEqual({ label: "Social", href: "/friends" });
  });
  it("names the parent page", () => {
    expect(shellParent("/trade-analyzer/L1", ctx)).toEqual({ label: "Trade Hub", href: "/trade-hub/L1?name=My%20League" });
    expect(shellParent("/players/L1/4046", ctx)?.label).toBe("Players");
    expect(shellParent("/waivers/L1", ctx)?.label).toBe("Today");
    expect(shellParent("/account", { leagueId: null, leagueName: "" })).toEqual({ label: "Your leagues", href: "/" });
  });
  it("walks a Fantasy Sim league page back up one page at a time, in or out of a real league", () => {
    for (const c of [ctx, { leagueId: null, leagueName: "" }]) {
      expect(shellParent("/sim-leagues/r1/lineup", c)).toEqual({ label: "League", href: "/sim-leagues/r1" });
      expect(shellParent("/sim-leagues/r1/commissioner", c)).toEqual({ label: "League", href: "/sim-leagues/r1" });
      expect(shellParent("/sim-leagues/r1/trades", c)).toEqual({ label: "League", href: "/sim-leagues/r1" });
      expect(shellParent("/sim-leagues/r1", c)).toEqual({ label: "Leagues", href: "/sim-leagues" });
      expect(shellParent("/sim-leagues", c)).toEqual({ label: "Fantasy Sim", href: "/gm-game" });
      expect(shellParent("/sim-leagues/leaderboard", c)).toEqual({ label: "Leagues", href: "/sim-leagues" });
      expect(shellParent("/sim-leagues/profile/abc", c)).toEqual({ label: "Leaderboard", href: "/sim-leagues/leaderboard" });
      expect(shellParent("/sim-daily/profile/abc", c)).toEqual({ label: "Leaderboard", href: "/sim-daily/leaderboard" });
      expect(shellParent("/sim-daily/leaderboard", c)).toEqual({ label: "Fantasy Sim", href: "/gm-game" });
      expect(shellParent("/sim-gauntlet", c)).toEqual({ label: "Fantasy Sim", href: "/gm-game" });
      expect(shellParent("/sim-gauntlet/night/2", c)).toEqual({ label: "The Gauntlet", href: "/sim-gauntlet" });
      expect(shellParent("/sim-lobby/x", c)).toEqual({ label: "Leagues", href: "/sim-lobby" });
    }
  });
  it("has no back on a tab root or in the game", () => {
    expect(shellParent("/dashboard/L1", ctx)).toBeNull();
    expect(shellParent("/trade-hub/L1", ctx)).toBeNull();
    expect(shellParent("/gm-game", { leagueId: null, leagueName: "" })).toBeNull();
  });
});

describe("league context for account-wide pages reached from a league (Trade History)", () => {
  it("takes the league from ?league= when the path has none, so the bar and back target stay in the league", () => {
    const ctx = shellLeagueContext(null, new URLSearchParams("league=L1&name=My%20League"), "League");
    expect(ctx).toEqual({ leagueId: "L1", leagueName: "My League" });
    expect(shellActiveTab("/trade-history", true)).toBe("trades");
    expect(shellParent("/trade-history", ctx)).toEqual({ label: "Trade Hub", href: "/trade-hub/L1?name=My%20League" });
    expect(shellTabs(ctx).map((tab) => tab.key)).toEqual(["today", "team", "trades", "league", "more"]);
  });
  it("prefers the path league and stays outside a league when neither is given", () => {
    expect(shellLeagueContext("P1", new URLSearchParams("league=Q&name=N"), "League").leagueId).toBe("P1");
    expect(shellLeagueContext(null, new URLSearchParams(""), "League")).toEqual({ leagueId: null, leagueName: "" });
    expect(shellParent("/trade-history", { leagueId: null, leagueName: "" })).toEqual({ label: "Your leagues", href: "/" });
  });
});
