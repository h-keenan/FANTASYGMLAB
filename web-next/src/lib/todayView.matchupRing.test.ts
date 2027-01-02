import { describe, expect, it } from "vitest";

import { buildTeamStatusMatchup } from "./teamStatus";
import { scoreCardView } from "./scoreCard";
import { todayMatchupRing, todayScoreCardInput } from "./todayView";

const line = (mine: number, theirs: number, pct: number) =>
  buildTeamStatusMatchup({
    week: 12,
    my_team: { roster_id: "1", team_name: "Revivalry", avatar_url: null, wins: 4, losses: 7, ties: 0 },
    opponent: { team_name: "Charmmanderr", owner_name: null, avatar_url: null, wins: 7, losses: 4, ties: 0 },
    win_probability: { available: true, probability: pct / 100, my_projected_total: mine, opponent_projected_total: theirs },
  })!;

describe("Today matchup hero model", () => {
  it("never draws red: trailing and a long shot are amber, leading is green", () => {
    const behind = todayMatchupRing(line(-0.5, 44.8, 13));
    expect(behind.chip).toEqual({ label: "Trailing by 45.3", tone: "warning" });
    expect(behind.tone).toBe("warning");
    const longShot = todayMatchupRing(line(100, 120, 3));
    expect(longShot.tone).not.toBe("danger");
    expect(todayMatchupRing(line(120, 100, 90)).chip?.tone).toBe("success");
  });

  it("carries both scores, both records and the win label for the hero", () => {
    const r = todayMatchupRing(line(-0.5, 44.8, 13));
    expect([r.mine, r.theirs, r.myRecord, r.opponentRecord, r.winLabel, r.week]).toEqual(["-0.5", "44.8", "4-7", "7-4", "13% to win", "Week 12"]);
  });

  it("has no record when wins / losses are not reported (nothing invented)", () => {
    const m = buildTeamStatusMatchup({ week: 3, my_team: { roster_id: "1", team_name: "A", avatar_url: null }, opponent: { team_name: "B", owner_name: null, avatar_url: null }, win_probability: { available: false } })!;
    expect(todayMatchupRing(m).myRecord).toBeNull();
    expect(todayMatchupRing(m).winLabel).toBeNull();
  });

  it("draws no score before any kickoff (the real 0.0 vs 0.0 is not shown) and keeps it once games start", () => {
    const base = {
      week: 15,
      my_team: { roster_id: "1", team_name: "Me", avatar_url: null, wins: 9, losses: 5, ties: 0 },
      opponent: { team_name: "Rival", owner_name: null, avatar_url: null, wins: 7, losses: 7, ties: 0 },
      win_probability: { available: true, probability: 0.6, my_projected_total: 110, opponent_projected_total: 100 },
      real_comparison: { my_points: 0, opponent_points: 0 },
    };
    const pre = todayMatchupRing(buildTeamStatusMatchup({ ...base, game_state: "pregame" })!);
    expect([pre.beforeKickoff, pre.mine, pre.theirs, pre.scoreLine, pre.chip]).toEqual([true, null, null, null, null]);
    expect(pre.winLabel).toBe("60% to win");
    const live = todayMatchupRing(buildTeamStatusMatchup({ ...base, game_state: "live", real_comparison: { my_points: 12.4, opponent_points: 3 } })!);
    expect([live.beforeKickoff, live.mine, live.theirs]).toEqual([false, "12.4", "3.0"]);
  });
});

describe("Today score card input", () => {
  it("shows the projections, labelled Projected, before kickoff (never as a score) with 'Before kickoff' as the status", () => {
    const m = { ...line(94.8, 97.2, 46), beforeKickoff: true };
    const view = scoreCardView(todayScoreCardInput(m));
    expect(view).toMatchObject({ week: "Week 12", status: "Before kickoff", mine: "94.8", theirs: "97.2", basisLabel: "Projected", winText: "46% to win", leader: "theirs" });
  });

  it("uses the real points once games are live and puts the lead line beside the state", () => {
    const m = { ...line(94.8, 97.2, 46), live: { mine: 40.2, opponent: 31.1 }, stateLabel: "Live" as const, beforeKickoff: false };
    const view = scoreCardView(todayScoreCardInput(m));
    expect(view).toMatchObject({ mine: "40.2", theirs: "31.1", basisLabel: "Live", leader: "mine" });
    expect(view.status).toBe("Live \u00B7 Leading by 9.1");
  });

  it("a final game may read 100% and says Final", () => {
    const m = { ...line(94.8, 97.2, 100), live: { mine: 101, opponent: 99 }, stateLabel: "Final" as const, beforeKickoff: false };
    expect(scoreCardView(todayScoreCardInput(m))).toMatchObject({ pct: 100, basisLabel: "Final" });
  });
});
