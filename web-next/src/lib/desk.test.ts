import { describe, expect, it } from "vitest";

import {
  deskActions,
  deskAvailability,
  deskLeagueRows,
  deskPlayersOn,
  deskScreenState,
  deskSummary,
  deskTradeIdeas,
  deskWaiverTargets,
  formatKickoff,
  isBeginnerMode,
  withSavedLeagues,
  type GlanceLike,
} from "./desk";

const TZ = "America/New_York";
const NOW = new Date("2026-11-08T17:00:00Z"); // Sunday noon ET
const rec = (label: string) => ({ record_label: label, wins: 1, losses: 0, ties: 0, standing_rank: null, team_count: 12, standings_available: false });
const glance: GlanceLike = {
  leagues: [
    { league_id: "a", league_name: "Sunday Regulars", record: rec("6-2"), matchup: { status: "live", result: "winning", points: 57.7, opponent_points: 49, opponent_name: "Rivals" }, action: { kind: "lineup", headline: "Check Matchup: J. Chase is out", why: "w", route: "matchup", player_id: "p1" }, playing_today: [{ player_id: "p1", name: "Josh Allen", position: "QB", team: "BUF", status: "live", kickoff_at: null }] },
    { league_id: "b", league_name: "Work League", record: rec("3-5"), matchup: { status: "live", result: "losing", points: 41.2, opponent_points: 60.8 }, waiver: { player_id: "w1", name: "Brock Bowers", position: "TE", team: "LV", reason: "Fills TE." }, action: { kind: "waiver", headline: "Top add: B. Bowers", why: "Fills TE.", route: "waivers", player_id: "w1" }, playing_today: [{ player_id: "p1", name: "Josh Allen", position: "QB", team: "BUF", status: "live", kickoff_at: null }] },
    { league_id: "c", league_name: "Family Dynasty", record: rec("5-3"), trade: { headline: "J. Cook for C. Lamb", partner_team_name: "X" }, matchup: { status: "pregame", points: null, opponent_points: null, next_kickoff_at: "2026-11-09T01:20:00Z" }, action: { kind: "trade", headline: "J. Cook for C. Lamb", why: "", route: "trade_hub", player_id: "" } },
  ],
};

describe("desk view model", () => {
  const rows = deskLeagueRows(glance, { now: NOW, timeZone: TZ });
  it("scores, kickoff time instead of 0.0, and the summary", () => {
    expect(rows.map((r) => [r.label, r.mine, r.theirs, r.kickoff])).toEqual([
      ["Winning", "57.7", "49.0", null],
      ["Losing", "41.2", "60.8", null],
      ["Tonight", null, null, "8:20 PM"],
    ]);
    expect(deskSummary(rows)).toBe("Winning 1 of 3 this week");
  });
  it("beginner words are plainer, same rows", () => {
    expect(deskLeagueRows(glance, { now: NOW, timeZone: TZ, beginner: true }).map((r) => r.label)).toEqual(["You're winning", "You're behind", "Tonight"]);
  });
  it("actions: lineup first, capped, with league names", () => {
    const a = deskActions(glance, 2);
    expect(a.map((x) => x.kind)).toEqual(["lineup", "waiver"]);
    expect(a[0].leagueName).toBe("Sunday Regulars");
  });
  it("players on now appear once, as J. Surname", () => {
    const p = deskPlayersOn(glance);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ name: "J. Allen", live: true, leagueNames: ["Sunday Regulars", "Work League"] });
  });
  it("ideas, waivers and availability", () => {
    expect(deskTradeIdeas(glance)[0].title).toBe("J. Cook for C. Lamb");
    expect(deskWaiverTargets(glance)[0]).toMatchObject({ title: "B. Bowers", detail: "Open in Work League" });
    expect(deskAvailability(glance)).toMatchObject({ matchups: true, actions: true, playersToday: true, tradeIdeas: true, waivers: true, news: false });
    expect(deskAvailability(null).matchups).toBe(false);
  });
  it("off-season: record and what matters now, no scores", () => {
    const r = deskLeagueRows({ leagues: [{ league_id: "a", league_name: "L", record: { ...rec("6-2"), standings_available: true, standing_rank: 3 }, need: { label: "Biggest Team Need", value: "TE" } }] });
    expect(r[0]).toMatchObject({ state: "record", label: "6-2", mine: null, detail: "3rd of 12, Biggest Team Need: TE" });
    expect(deskSummary(r)).toBe("Off-season");
  });
  it("one league failing is that row only; imported leagues are not failures", () => {
    const r = deskLeagueRows({ leagues: glance.leagues.slice(0, 1), failed_leagues: [{ league_id: "x", league_name: "Broken", reason: "unavailable" }, { league_id: "y", league_name: "ESPN", reason: "espn_not_supported" }] });
    expect(r.map((x) => [x.state, x.failed])).toEqual([["winning", false], ["failed", true], ["unavailable", false]]);
    expect(deskSummary(r)).toBe("Winning this week");
  });
  it("an older server (no new fields, Free upsell only) still lists every saved league", () => {
    const g = withSavedLeagues({ leagues: [], failed_leagues: [] }, [{ league_id: "s1", league_name: "Mine" }]);
    expect(deskLeagueRows(g).map((r) => [r.name, r.state, r.opens])).toEqual([["Mine", "record", true]]);
    expect(deskAvailability(g)).toMatchObject({ actions: false, playersToday: false });
  });
  it("screen states", () => {
    expect(deskScreenState({ glance: null, loading: true, offline: false, savedLeagueCount: null })).toBe("loading");
    expect(deskScreenState({ glance: null, loading: false, offline: true, savedLeagueCount: null })).toBe("offline");
    expect(deskScreenState({ glance: { leagues: [] }, loading: false, offline: false, savedLeagueCount: 0 })).toBe("no_league");
    expect(deskScreenState({ glance, loading: false, offline: true, savedLeagueCount: 3 })).toBe("ready");
  });
  it("kickoff time and mode", () => {
    expect(formatKickoff("2026-11-09T01:20:00Z", TZ)).toBe("8:20 PM");
    expect(formatKickoff("junk")).toBeNull();
    expect(isBeginnerMode("new_to_fantasy") && isBeginnerMode("beginner")).toBe(true);
    expect(isBeginnerMode("advanced") || isBeginnerMode(null)).toBe(false);
  });
});
