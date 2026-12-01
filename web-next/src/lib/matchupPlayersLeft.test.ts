import { describe, expect, it } from "vitest";

import { kickoffLabel, playersLeftFromMatchup, type PlayersLeftSide, type PlayersLeftSource } from "./matchupPlayersLeft";

const base = { tier: null, position: "WR" } as const;
const p = (over: Partial<PlayersLeftSource> & { name: string }): PlayersLeftSource => ({ player_id: over.name, team: "CIN", ...base, ...over });
const side = (starters: PlayersLeftSource[], live = true): PlayersLeftSide => ({ has_live_data: live, real_starters: live ? starters : [], starters: live ? [] : starters });

describe("playersLeftFromMatchup", () => {
  it("keeps only players whose game is not finished, live ones first, with clock and live points", () => {
    const mine = side([
      p({ name: "Done Guy", game_status: "final", game_final: true }),
      p({ name: "Upcoming Guy", game_status: "scheduled", game_kickoff_at: "2026-11-29T21:25:00Z", projection: { point_estimate: 15.5 } }),
      p({ name: "Live Guy", game_status: "in_progress", game_clock_label: "Q4 1:02", actual_points: 22.7, game_opponent: "PIT" }),
    ]);
    const opp = side([
      p({ name: "Bye Guy", projection: { status: "bye_week" } }),
      p({ name: "Out Guy", ruled_out: true }),
      p({ name: "Their Live", team: "PIT", game_status: "in_progress", game_clock_label: "Q4 1:02", actual_points: 21.8, game_opponent: "CIN" }),
    ]);
    const left = playersLeftFromMatchup(mine, opp);
    expect(left.mine.map((x) => x.name)).toEqual(["Live Guy", "Upcoming Guy"]);
    expect(left.mine[0]).toMatchObject({ status: "live", clock: "Q4 1:02", points: 22.7 });
    expect(left.mine[1]).toMatchObject({ status: "upcoming", points: null, projected: 15.5 });
    expect(left.opponent.map((x) => x.name)).toEqual(["Their Live"]);
    // CIN-PIT is one game even though both sides have a player in it.
    expect(left.liveGames).toBe(1);
    expect(left.clock).toBe("Q4 1:02");
  });

  it("reads the suggested starters before Sleeper locks the week", () => {
    const left = playersLeftFromMatchup(side([p({ name: "A" })], false), side([p({ name: "B" }), p({ name: "C" })], false));
    expect(left.mine).toHaveLength(1);
    expect(left.opponent).toHaveLength(2);
    expect(left.liveGames).toBe(0);
    expect(left.clock).toBeNull();
  });

  it("formats a kickoff, and tolerates a missing or bad one", () => {
    expect(kickoffLabel(null)).toBeNull();
    expect(kickoffLabel("nope")).toBeNull();
    expect(kickoffLabel("2026-11-29T21:25:00Z")).toMatch(/\d{1,2}:\d{2}/);
  });
});
