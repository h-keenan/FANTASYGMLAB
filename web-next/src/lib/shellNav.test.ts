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
  const ctx = { leagueId: null, leagueName: "" };
  it("is Desk / Team / Trades / Players / More, the same everywhere", () => {
    expect(shellTabs(ctx).map((t) => t.label)).toEqual(["Desk", "Team", "Trades", "Players", "More"]);
    expect(shellTabs({ leagueId: "L1", leagueName: "My League" }).map((t) => t.label)).toEqual(["Desk", "Team", "Trades", "Players", "More"]);
    expect(shellTabs(ctx)[0].href).toBe("/desk");
    expect(shellTabs(ctx)[4].href).toBeUndefined();
  });
  it("Team / Trades / Players act on the current league, else the bare section (which shows the connect state with none)", () => {
    const withLeague = shellTabs(ctx, { current: { id: "L1", name: "My League" } });
    expect(withLeague.map((t) => t.href)).toEqual(["/desk", "/my-team/L1?name=My%20League", "/trade-hub/L1?name=My%20League", "/players/L1?name=My%20League", undefined]);
    expect(shellTabs(ctx).map((t) => t.href)).toEqual(["/desk", "/my-team", "/trade-hub", "/players", undefined]);
  });
  it("the Beginner Desk bar is Desk / My team / Learn / More", () => {
    expect(shellTabs(ctx, { beginner: true }).map((t) => [t.label, t.href])).toEqual([["Desk", "/desk"], ["My team", "/my-team"], ["Learn", "/learn"], ["More", undefined]]);
  });
});

describe("route to tab mapping", () => {
  it.each([
    ["/desk", "desk"],
    ["/desk/edit", "desk"],
    ["/", "desk"],
    ["/my-team/L1", "team"],
    ["/waivers/L1", "team"],
    ["/dashboard/L1", "desk"],
    ["/gm-plan/L1", "team"],
    ["/trade-hub/L1", "trades"],
    ["/trade-analyzer/L1", "trades"],
    ["/players/L1", "players"],
    ["/players", "players"],
    ["/account", "more"],
    ["/leagues", "desk"],
    ["/news", "more"],
  ])("%s lights %s", (path, tab) => {
    expect(shellActiveTab(path)).toBe(tab);
  });
  it("the Beginner bar lights More for pages it keeps under More", () => {
    expect(shellActiveTab("/trade-hub/L1", true, true)).toBe("more");
    expect(shellActiveTab("/players/L1", true, true)).toBe("more");
    expect(shellActiveTab("/learn", false, true)).toBe("learn");
    expect(shellActiveTab("/my-team/L1", true, true)).toBe("team");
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
  it("names the parent page", () => {
    expect(shellParent("/trade-analyzer/L1", ctx)).toEqual({ label: "Trade Hub", href: "/trade-hub/L1?name=My%20League" });
    expect(shellParent("/players/L1/4046", ctx)?.label).toBe("Players");
    expect(shellParent("/waivers/L1", ctx)?.label).toBe("Today");
    expect(shellParent("/account", { leagueId: null, leagueName: "" })).toEqual({ label: "The Desk", href: "/desk" });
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
    expect(shellActiveTab("/trade-history")).toBe("trades");
    expect(shellParent("/trade-history", ctx)).toEqual({ label: "Trade Hub", href: "/trade-hub/L1?name=My%20League" });
    expect(shellTabs(ctx).map((tab) => tab.key)).toEqual(["desk", "team", "trades", "players", "more"]);
  });
  it("prefers the path league and stays outside a league when neither is given", () => {
    expect(shellLeagueContext("P1", new URLSearchParams("league=Q&name=N"), "League").leagueId).toBe("P1");
    expect(shellLeagueContext(null, new URLSearchParams(""), "League")).toEqual({ leagueId: null, leagueName: "" });
    expect(shellParent("/trade-history", { leagueId: null, leagueName: "" })).toEqual({ label: "The Desk", href: "/desk" });
  });
});
