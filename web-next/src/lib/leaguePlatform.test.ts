import { describe, expect, it } from "vitest";

import { ESPN_SUPPORTED_SEGMENTS, IMPORTED_LEAGUE_ROUTES, LEAGUE_PAGE_ROUTE, availableLeagueHref, espnSeasonOptions, espnUnavailableLeagueId, importDefaultSeason, importedPlatformLabel, leagueServes, leaguePageAvailable, isEspnLeagueId, leagueHomePath, leagueRecapAvailable, notAvailableMessage, rosterNewsAvailable } from "./leaguePlatform";

const ESPN_ID = "espn:42654852:2026";
const ENCODED = encodeURIComponent(ESPN_ID);

describe("leaguePlatform", () => {
  it("recognises ESPN league ids by their prefix only", () => {
    expect(isEspnLeagueId(ESPN_ID)).toBe(true);
    expect(isEspnLeagueId("1180112345678901234")).toBe(false);
    expect(isEspnLeagueId(null)).toBe(false);
  });

  it("treats Yahoo leagues like other imported leagues, with their own label", () => {
    expect(isEspnLeagueId("yahoo:461.l.12345:2026")).toBe(true);
    expect(notAvailableMessage("yahoo:461.l.12345:2026")).toBe("Not available for Yahoo leagues.");
  });

  it("treats Fleaflicker and MFL leagues like ESPN leagues, with their own label", () => {
    expect(isEspnLeagueId("fleaflicker:206154:2025")).toBe(true);
    expect(isEspnLeagueId("mfl:10015:2025")).toBe(true);
    expect(isEspnLeagueId("unknown:1:2025")).toBe(false);
    expect(importedPlatformLabel("mfl:10015:2025")).toBe("MFL");
    expect(notAvailableMessage("fleaflicker:206154:2025")).toBe("Not available for Fleaflicker leagues.");
    expect(espnUnavailableLeagueId(`/waivers/${encodeURIComponent("mfl:10015:2025")}`)).toBe("mfl:10015:2025");
    expect(leagueHomePath("mfl:10015:2025", "X")).toBe(`/dashboard/${encodeURIComponent("mfl:10015:2025")}?name=X`);
  });

  it("keeps ESPN leagues off pages they can't feed, for encoded and raw ids", () => {
    expect(espnUnavailableLeagueId(`/alerts/${ENCODED}`)).toBe(ESPN_ID);
    expect(espnUnavailableLeagueId(`/waivers/${ESPN_ID}`)).toBe(ESPN_ID);
    expect(espnUnavailableLeagueId(`/trade-hub/${ENCODED}`)).toBe(ESPN_ID);
  });

  it("lets ESPN leagues open the supported pages, and never gates Sleeper leagues", () => {
    expect(espnUnavailableLeagueId(`/dashboard/${ENCODED}`)).toBeNull();
    expect(espnUnavailableLeagueId(`/matchup/${ENCODED}`)).toBeNull();
    expect(espnUnavailableLeagueId(`/my-team/${ENCODED}`)).toBeNull();
    expect(espnUnavailableLeagueId(`/trade-analyzer/${ENCODED}`)).toBeNull();
    expect(espnUnavailableLeagueId(`/players/${ENCODED}/9221`)).toBeNull();
    expect(espnUnavailableLeagueId(`/league-rankings/${ENCODED}`)).toBeNull();
    expect(espnUnavailableLeagueId("/dashboard/1180112345678901234")).toBeNull();
    expect(espnUnavailableLeagueId("/portfolio")).toBeNull();
    expect(espnUnavailableLeagueId("/")).toBeNull();
  });

  it("opens every league on its Dashboard", () => {
    expect(leagueHomePath("123", "Dynasty")).toBe("/dashboard/123?name=Dynasty");
    expect(leagueHomePath(ESPN_ID, "FFLR Test League")).toBe(`/dashboard/${ENCODED}?name=FFLR%20Test%20League`);
  });
});

describe("espnImportFailureResult", () => {
  it("maps reasons to privacy-safe analytics results", async () => {
    const { espnImportFailureResult } = await import("./leaguePlatform");
    expect(espnImportFailureResult("private_league")).toBe("espn_private");
    expect(espnImportFailureResult("league_not_found")).toBe("espn_not_found");
    expect(espnImportFailureResult("espn_unavailable")).toBe("espn_error");
    expect(espnImportFailureResult(undefined)).toBe("espn_error");
  });
});

describe("ESPN login copy", () => {
  it("explains the cookies and prefers the server's failure message", async () => {
    const { ESPN_COOKIE_STEPS, ESPN_LOGIN_WHY, espnCredentialFailureMessage } = await import("./leaguePlatform");
    expect(ESPN_COOKIE_STEPS.join(" ")).toMatch(/espn_s2/);
    expect(ESPN_COOKIE_STEPS.join(" ")).toMatch(/SWID/);
    expect(ESPN_LOGIN_WHY).toMatch(/encrypted/);
    expect(espnCredentialFailureMessage({ reason: "x", message: "Server says." })).toBe("Server says.");
    expect(espnCredentialFailureMessage({ reason: "not_configured" })).toMatch(/isn't available right now/);
    expect(espnCredentialFailureMessage(null)).toMatch(/Check both values/);
  });
});

describe("league platform wording and link", () => {
  it("names Sleeper for Sleeper ids and the imported platform otherwise, linking only Sleeper", async () => {
    const { leaguePlatformName, leaguePlatformUrl } = await import("./leaguePlatform");
    expect(leaguePlatformName("123")).toBe("Sleeper");
    expect(leaguePlatformName(undefined)).toBe("Sleeper");
    expect(leaguePlatformName("espn:1:2026")).toBe("ESPN");
    expect(leaguePlatformName("mfl:1:2026")).toBe("MFL");
    expect(leaguePlatformUrl("123")).toBe("https://sleeper.com/leagues/123");
    expect(leaguePlatformUrl("espn:1:2026")).toBeNull();
    expect(leaguePlatformUrl(null)).toBeNull();
  });

  it("the weekly recap exists for Sleeper leagues only", () => {
    expect(leagueRecapAvailable("123")).toBe(true);
    for (const id of ["espn:1:2026", "yahoo:1:2026", "mfl:1:2026", "fleaflicker:1:2026"]) expect(leagueRecapAvailable(id)).toBe(false);
  });
});

describe("rosterNewsAvailable", () => {
  it("is false for every imported league and for no league", () => {
    expect(rosterNewsAvailable("123")).toBe(true);
    for (const id of ["espn:1:2026", "yahoo:1:2026", "mfl:1:2026", "fleaflicker:1:2026", "", null]) expect(rosterNewsAvailable(id)).toBe(false);
  });
});

describe("the one list of what an imported league serves", () => {
  it("opens exactly the pages whose route the platform serves", () => {
    for (const [segment, route] of Object.entries(LEAGUE_PAGE_ROUTE)) {
      expect(ESPN_SUPPORTED_SEGMENTS.has(segment), segment).toBe(IMPORTED_LEAGUE_ROUTES.includes(route));
      expect(leaguePageAvailable(segment, ESPN_ID), segment).toBe(leagueServes(ESPN_ID, route));
      expect(leaguePageAvailable(segment, "1180112345678901234"), segment).toBe(true);
    }
    expect(availableLeagueHref(`/trade-offer/${ENCODED}`)).toBeNull();
    expect(availableLeagueHref(`/dashboard/${ENCODED}`)).not.toBeNull();
  });

  it("answers every route for Sleeper and only the listed ones for an imported league", () => {
    expect(leagueServes("123", "/waivers")).toBe(true);
    for (const id of [ESPN_ID, "yahoo:1:2026", "mfl:1:2026", "fleaflicker:1:2026"]) {
      for (const route of ["/dashboard", "/players/search", "/players/9221/rank", "/archive", "/restore"]) expect(leagueServes(id, route), `${id} ${route}`).toBe(true);
      for (const route of ["/waivers", "/idp/values", "/games/season-sim", "/guillotine", "/keepers", "/playoff-odds", "/teams/3/sheet", "/trade-target"]) expect(leagueServes(id, route), `${id} ${route}`).toBe(false);
    }
  });
});

describe("import season picker", () => {
  it("defaults to the season in effect, not the calendar year, until kickoff", () => {
    expect(importDefaultSeason(new Date(2027, 0, 1))).toBe(2026);
    expect(importDefaultSeason(new Date(2027, 7, 31))).toBe(2026);
    expect(importDefaultSeason(new Date(2027, 8, 9))).toBe(2027);
  });

  it("still lets the user pick another season, including next season once the new year has started", () => {
    expect(espnSeasonOptions(new Date(2026, 11, 31))).toEqual([2026, 2025, 2024]);
    expect(espnSeasonOptions(new Date(2027, 0, 1))).toEqual([2027, 2026, 2025, 2024]);
    expect(espnSeasonOptions(new Date(2027, 8, 10))).toEqual([2027, 2026, 2025]);
  });
});
