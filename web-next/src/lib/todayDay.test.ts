import { describe, expect, it } from "vitest";

import { todayBigNumbers, todayGames, todayLineupRows, type DayPlayerInput } from "./todayDay";

const base = (over: Partial<DayPlayerInput>): DayPlayerInput => ({ name: "Josh Allen", position: "QB", team: "BUF", ...over });
const side = (starters: DayPlayerInput[]) => ({ starters });

describe("todayGames", () => {
  it("is empty with no matchup, no team or no opponent (offseason, bye)", () => {
    expect(todayGames(null)).toEqual([]);
    expect(todayGames({ my_team: side([base({})]), opponent: null })).toEqual([]);
  });
  it("lists each real game once, live first, with scores only once started", () => {
    const games = todayGames({
      my_team: side([
        base({ team: "BUF", game_opponent: "NE", game_is_home: true, game_status: "in_progress", game_clock_label: "Q4 2:11", game_team_score: 24, game_opponent_score: 17 }),
        base({ name: "Tyreek Hill", team: "NE", game_opponent: "BUF", game_is_home: false, game_status: "in_progress", game_clock_label: "Q4 2:11", game_team_score: 17, game_opponent_score: 24 }),
        base({ name: "Bijan Robinson", team: "ATL", game_opponent: "NO", game_is_home: false, game_status: "scheduled", game_team_score: 0, game_opponent_score: 0 }),
      ]),
      opponent: side([base({ name: "Joe Burrow", team: "CIN", game_opponent: "PIT", game_is_home: true, game_status: "final", game_team_score: 20, game_opponent_score: 10 })]),
    });
    expect(games.map((g) => g.key)).toEqual(["BUF-NE", "ATL-NO", "CIN-PIT"]);
    expect(games[0]).toMatchObject({ state: "live", status: "Q4 2:11", home: { code: "BUF", score: 24 }, away: { code: "NE", score: 17 } });
    expect(games[1]).toMatchObject({ state: "upcoming", away: { code: "ATL", score: null }, home: { code: "NO", score: null } });
    expect(games[2]).toMatchObject({ state: "final", status: "Final" });
  });
});

describe("todayLineupRows", () => {
  it("uses J. Surname, points once his game started, the projection before", () => {
    const rows = todayLineupRows({
      my_team: side([
        base({ slot: "QB", game_started: true, actual_points: 21.84, game_status: "in_progress", game_clock_label: "Q4 2:11", game_opponent: "NE", game_is_home: true }),
        base({ name: "James Cook", position: "RB", team: "BUF", slot: "RB", projection: { point_estimate: 16.06 }, game_opponent: "MIA", game_is_home: false }),
        base({ name: "Nobody", position: "WR", team: "FA" }),
      ]),
      opponent: null,
    });
    expect(rows[0]).toMatchObject({ name: "J. Allen", slot: "QB", value: "21.8", valueKind: "points", sub: "vs NE, Q4 2:11" });
    expect(rows[1]).toMatchObject({ name: "J. Cook", value: "16.1", valueKind: "projected", sub: "at MIA" });
    expect(rows[2]).toMatchObject({ value: null, valueKind: null, sub: null });
  });
  it("is empty with no lineup", () => {
    expect(todayLineupRows(null)).toEqual([]);
  });
});

describe("todayBigNumbers", () => {
  it("shows the projection before kickoff, live points with the projection under them after", () => {
    expect(todayBigNumbers({ myProjected: 118.2, opponentProjected: 109, live: { mine: 0, opponent: 0 }, beforeKickoff: true })).toEqual({
      me: { big: "118.2", sub: "projected" },
      them: { big: "109.0", sub: "projected" },
    });
    expect(todayBigNumbers({ myProjected: 118.2, opponentProjected: 109, live: { mine: 37.9, opponent: 31.2 } })).toEqual({
      me: { big: "37.9", sub: "118 projected" },
      them: { big: "31.2", sub: "109 projected" },
    });
    expect(todayBigNumbers({ myProjected: null, opponentProjected: null, live: null }).me.big).toBeNull();
  });
});
