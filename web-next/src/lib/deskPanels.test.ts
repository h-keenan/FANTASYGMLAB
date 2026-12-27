import { describe, expect, it } from "vitest";

import { deskIsLive, deskPanels, deskPanelsFor, updatedAgo } from "./deskPanels";
import { defaultDeskLayout, moveSection, toggleSection } from "./deskSections";

const rec = { record_label: "6-2", wins: 6, losses: 2, ties: 0, standing_rank: 3, team_count: 12, standings_available: true };
const player = { player_id: "4984", name: "J. Allen", position: "QB", team: "BUF", status: "live", kickoff_at: null, points: 21.8 };
const win = { league_id: "a", league_name: "Sunday Regulars", record: rec, matchup: { status: "live", result: "winning", points: 57.7, opponent_points: 49, opponent_name: "R" }, playing_today: [player] };
const lose = { league_id: "b", league_name: "Work League", record: rec, matchup: { status: "live", result: "losing", points: 41.2, opponent_points: 60.8, opponent_name: "M" } };
const games = [{ away: "NE", home: "BUF", away_score: 17, home_score: 24, state: "in", label: "Q4 2:11" }];
const g = (leagues: object[], extra: object = {}) => ({ leagues, ...extra }) as never;
const ids = (list: Array<{ id: string }>) => list.map((p) => p.id);

describe("deskPanels", () => {
  it("one panel per league, in the glance order, with score, line and the starter on his team", () => {
    const panels = deskPanelsFor("league_scores", g([win, lose]), "advanced");
    expect(ids(panels)).toEqual(["league:a", "league:b"]);
    const first = panels[0];
    expect(first.kind === "league" && first.row.mine).toBe("57.7");
    expect(first.kind === "league" && first.starter).toMatchObject({ playerId: "4984", team: "BUF" });
    expect(first.kind === "league" && first.target).toMatchObject({ kind: "home", leagueId: "a" });
  });
  it("before kickoff the line is the kickoff time, never 0.0", () => {
    const soon = { league_id: "k", league_name: "Family Dynasty", record: rec, matchup: { status: "pregame", next_kickoff_at: "2026-09-13T00:20:00Z" } };
    const [p] = deskPanelsFor("league_scores", g([soon]), "advanced", { timeZone: "UTC" });
    expect(p.kind === "league" && p.line).toMatch(/Kickoff \d+:\d\d/);
    expect(p.kind === "league" && p.row.mine).toBeNull();
  });
  it("Beginner shows one matchup: the first league that is going", () => {
    expect(ids(deskPanelsFor("league_scores", g([{ league_id: "z", league_name: "Z", record: rec }, win, lose]), "beginner"))).toEqual(["league:a"]);
  });
  it("Your players carries live points and how many are on; it opens the Matchup of his league", () => {
    const [p] = deskPanelsFor("players_on_now", g([win]), "advanced");
    expect(p.kind === "players" && p.line).toBe("1 playing");
    expect(p.kind === "players" && p.players[0].points).toBe(21.8);
    expect(p.target).toMatchObject({ kind: "matchup", leagueId: "a", playerId: "4984" });
  });
  it("NFL games show the score and clock only for games your players are in, scores only once started", () => {
    const [p] = deskPanelsFor("nfl_games", g([win], { nfl_games: [...games, { away: "CIN", home: "PIT", away_score: null, home_score: null, state: "pre", label: null }] }), "advanced");
    expect(p.kind === "games" && p.games[0]).toMatchObject({ away: "NE", home: "BUF", awayScore: 17, homeScore: 24, label: "Q4 2:11", live: true });
    expect(p.kind === "games" && p.games[1]).toMatchObject({ awayScore: null, homeScore: null });
  });
  it("what we cannot get is hidden: no games, no players, no news means no panel, and nothing is a zero", () => {
    expect(deskPanelsFor("nfl_games", g([win]), "advanced")).toEqual([]);
    expect(deskPanelsFor("players_on_now", g([lose]), "advanced")).toEqual([]);
    for (const id of ["trade_ideas", "waiver_targets", "news"]) expect(deskPanelsFor(id, g([win]), "advanced")).toEqual([]);
    expect(deskPanelsFor("league_scores", null, "advanced")).toEqual([]);
  });
  it("there is no Needs attention panel in either mode; trades, waivers and news start off", () => {
    const rich = { ...win, action: { kind: "lineup", headline: "x", why: "w", route: "matchup", player_id: "1" }, trade: { headline: "J. Cook for C. Lamb", partner_team_name: "X" }, waiver: { player_id: "w", name: "Brock Bowers", position: "TE", team: "LV", reason: "r" }, news: { news_count: 1, injury_count: 0 } };
    for (const mode of ["advanced", "beginner"] as const) expect(deskPanelsFor("needs_attention", g([rich]), mode)).toEqual([]);
    expect(ids(deskPanels(g([rich], { nfl_games: games }), defaultDeskLayout(), "advanced"))).toEqual(["league:a", "players_on_now", "nfl_games"]);
    const on = ["trade_ideas", "waiver_targets", "news"].reduce((l, id) => toggleSection(l, id, true, 1), defaultDeskLayout());
    expect(ids(deskPanels(g([rich], { nfl_games: games }), on, "advanced"))).toEqual(["league:a", "players_on_now", "nfl_games", "trade_ideas", "waiver_targets", "news"]);
  });
  it("order and off come from the saved layout", () => {
    const base = g([win], { nfl_games: games });
    expect(ids(deskPanels(base, toggleSection(defaultDeskLayout(), "league_scores", false, 1), "advanced"))).toEqual(["players_on_now", "nfl_games"]);
    expect(ids(deskPanels(base, moveSection(defaultDeskLayout(), "nfl_games", -2, 2, "advanced"), "advanced"))[0]).toBe("nfl_games");
  });
  it("live polling runs only when a game or a player is live", () => {
    expect(deskIsLive(g([win]))).toBe(true);
    expect(deskIsLive(g([lose], { nfl_games: [{ ...games[0], state: "post" }] }))).toBe(false);
    expect(deskIsLive(null)).toBe(false);
  });
  it("Updated N min ago comes from the server's read time", () => {
    const now = new Date("2026-09-13T20:00:00Z");
    expect(updatedAgo("2026-09-13T19:58:00Z", now)).toBe("Updated 2 min ago");
    expect(updatedAgo(undefined, now)).toBe("");
    expect(updatedAgo("garbage", now)).toBe("");
  });
});
