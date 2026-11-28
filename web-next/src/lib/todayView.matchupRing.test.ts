import { describe, expect, it } from "vitest";

import { buildTeamStatusMatchup } from "./teamStatus";
import { todayMatchupRing } from "./todayView";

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
    expect(behind.chip).toEqual({ label: "trailing 45.3", tone: "warning" });
    expect(behind.tone).toBe("warning");
    const longShot = todayMatchupRing(line(100, 120, 3));
    expect(longShot.tone).not.toBe("danger");
    expect(todayMatchupRing(line(120, 100, 90)).chip?.tone).toBe("success");
  });

  it("carries both scores, both records and the win label for the hero", () => {
    const r = todayMatchupRing(line(-0.5, 44.8, 13));
    expect([r.mine, r.theirs, r.myRecord, r.opponentRecord, r.winLabel, r.week]).toEqual(["-0.5", "44.8", "4-7", "7-4", "13% to win", "WK 12"]);
  });

  it("has no record when wins / losses are not reported (nothing invented)", () => {
    const m = buildTeamStatusMatchup({ week: 3, my_team: { roster_id: "1", team_name: "A", avatar_url: null }, opponent: { team_name: "B", owner_name: null, avatar_url: null }, win_probability: { available: false } })!;
    expect(todayMatchupRing(m).myRecord).toBeNull();
    expect(todayMatchupRing(m).winLabel).toBeNull();
  });
});
