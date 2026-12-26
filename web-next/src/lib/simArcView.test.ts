import { describe, expect, it } from "vitest";

import {
  simAwardRows,
  simFormModel,
  simGameDayModel,
  simPathModel,
  simPictureChip,
  simPictureRows,
  simRaceChips,
  simRaceModel,
  simRivalryModel,
  simSinceLine,
  simWeekShareModel,
  simYourPathLine,
} from "./simArcView";
import type { SimArc, SimArcTeam, SimWeekRecap } from "./simGame";

const team = (rank: number, over: Partial<SimArcTeam> = {}): SimArcTeam => ({
  rank, team_id: `t${rank}`, name: rank === 2 ? "Handcuff Heroes" : `Team Number ${rank}`, persona_id: null, is_you: rank === 2, wins: 7 - rank, losses: rank, ties: 0, pf: 100,
  seed: null, playoff_status: rank <= 6 ? "in" : "out", cut_margin: 0, clinch: null, odds: 0.5, bye: rank <= 2, games_left: 8, ...over,
});

function arc(over: Partial<SimArc> = {}): SimArc {
  const picture = Array.from({ length: 12 }, (_, i) => team(i + 1, { cut_margin: i < 6 ? 6 - i : -(i - 5) }));
  const week = (n: number) => ({ week: n, ranks: Object.fromEntries(picture.map((t) => [t.team_id, ((t.rank + n) % 12) + 1])), wins: {} });
  return {
    season_no: 1, week: 7, regular_weeks: 14, playoff_spots: 6, bye_spots: 2, weeks: [week(1), week(2), week(3)], missing_weeks: [], history_from: 1, picture,
    path: [{ week: 7, bye: false, team_id: "t1", name: "Prime Time Pythons", rank: 1, wins: 5, losses: 0, ties: 0 }, { week: 8, bye: true }, { week: 9, bye: false, team_id: "t11", name: "Waiver Wolves", rank: 11, wins: 1, losses: 4, ties: 0 }],
    form: [{ week: 1, result: "w", pts: 120, opp_pts: 100, opponent_name: "A" }, { week: 2, result: "l", pts: 90, opp_pts: 100, opponent_name: "B" }],
    runs: { longest_w: 3, longest_l: 2, current: "L2" }, awards: [], awards_since: null, rivals: [], rivals_since: null, ...over,
  };
}

describe("rank race", () => {
  it("needs two stored weeks and says which weeks are missing", () => {
    expect(simRaceModel(arc({ weeks: [] }))).toBeNull();
    const m = simRaceModel(arc({ missing_weeks: [1, 2], history_from: 3 }))!;
    expect(m.note).toBe("Standings were not stored for weeks 1, 2: the race starts at week 3.");
    expect(m.series[0]).toMatchObject({ isYou: true, role: "you" });
    expect(m.series[0].points).toHaveLength(3);
    expect(m.cutAfter).toBe(6);
  });
  it("draws you, the leader and the nearest teams, with legend chips", () => {
    const a = arc();
    const m = simRaceModel(a, 4)!;
    expect(m.series.map((s) => s.role)).toEqual(["you", "leader", "rival", "field"]);
    expect(simRaceChips(a, m).map((c) => c.label)).toEqual(["You #2", "1 #1", "3 #3"]);
  });
  it("finds your peak only when you moved", () => {
    const a = arc();
    const flat = { ...a, weeks: a.weeks.map((w) => ({ ...w, ranks: { ...w.ranks, t2: 4 } })) };
    expect(simRaceModel(flat)!.peak).toBeNull();
    expect(simRaceModel(a)!.peak).not.toBeNull();
  });
});

describe("playoff picture", () => {
  it("never labels anyone with a red-only state: bye, cut margin, on the line, back, clinched, out", () => {
    expect(simPictureChip(team(1, { cut_margin: 3 }), 6)).toEqual({ label: "Bye path", tone: "success" });
    expect(simPictureChip(team(3, { cut_margin: 2 }), 6)).toEqual({ label: "+2 over cut", tone: "accent" });
    expect(simPictureChip(team(6, { cut_margin: 0.5, bye: false }), 6)).toEqual({ label: "On the line", tone: "warning" });
    expect(simPictureChip(team(7, { cut_margin: -2 }), 6)).toEqual({ label: "2 wins back", tone: "muted" });
    expect(simPictureChip(team(3, { clinch: "clinched", bye: false }), 6)).toEqual({ label: "Clinched", tone: "success" });
    expect(simPictureChip(team(9, { clinch: "eliminated" }), 6)).toEqual({ label: "Eliminated", tone: "muted" });
    expect(simPictureChip(team(9, { cut_margin: -3, games_left: 0 }), 6)).toEqual({ label: "Out", tone: "muted" });
  });
  it("windows to the rows around you and the cut, and marks the cut row", () => {
    const rows = simPictureRows(arc(), { window: 6 });
    expect(rows).toHaveLength(6);
    expect(rows.some((r) => r.team.is_you)).toBe(true);
    expect(rows.find((r) => r.cutBelow)!.team.rank).toBe(6);
    expect(simPictureRows(arc())[0].odds).toBe("~50%");
  });
  it("describes your path honestly (engine estimate, not a probability claim)", () => {
    const a = arc();
    expect(simYourPathLine(a)).toBe("5 wins over the cut · about 50% to make it (the engine's estimate)");
    const clinched = arc({ picture: arc().picture.map((t) => (t.is_you ? { ...t, clinch: "clinched" as const } : t)) });
    expect(simYourPathLine(clinched)).toBe("You have clinched a playoff bye.");
  });
  it("rates the path by the opponent's rank in thirds", () => {
    const p = simPathModel(arc())!;
    expect(p.games.map((g) => g.difficulty)).toEqual(["Hard", null, "Soft"]);
    expect(p.games.find((g) => g.difficulty === "Hard")!.tone).toBe("warning");
    expect(p.line).toBe("2 games left");
    expect(simPathModel(arc({ path: [] }))).toBeNull();
  });
});

describe("form, awards and rivalry", () => {
  it("records losses as amber L letters and the longest runs", () => {
    const f = simFormModel(arc())!;
    expect(f.letters.map((l) => [l.letter, l.tone])).toEqual([["W", "success"], ["L", "warning"]]);
    expect(f.runs).toBe("Longest win run 3 · longest losing run 2");
  });
  it("words each award from its own facts and flags yours", () => {
    const rows = simAwardRows(
      [
        { key: "hard_luck", team_id: "t4", team_name: "The Auditors", pts: 118.4, opp_pts: 120, opponent_id: "t2", opponent_name: "Handcuff Heroes" },
        { key: "best_manager", team_id: "t2", team_name: "Handcuff Heroes", efficiency: 0.92, pts: 128.6, optimal_pts: 139.8 },
        { key: "player_of_week", team_id: "t2", team_name: "Handcuff Heroes", pts: 31.4, player: { id: "p1", name: "Ja'Marr Chase" } as never },
      ],
      "t2",
    );
    expect(rows.map((r) => r.key)).toEqual(["player_of_week", "best_manager", "hard_luck"]);
    expect(rows[0]).toMatchObject({ who: "Ja'Marr Chase", isYou: true, detail: "31.4 pts · your team" });
    expect(rows[1]).toMatchObject({ who: "You", detail: "92% lineup efficiency (128.6 of 139.8)" });
    expect(rows[2].detail).toBe("118.4 pts in a loss to you (120.0)");
  });
  it("says since when a history exists, never more", () => {
    expect(simSinceLine({ season_no: 1, week: 3 }, "Awards")).toBe("Awards since Season 1, Week 3");
    expect(simSinceLine(null, "Awards")).toBe("Awards: none recorded yet");
  });
  it("needs two meetings for a rivalry and picks the most played", () => {
    const base = { persona_id: null, last: null, rank: 1 };
    expect(simRivalryModel(arc({ rivals: [{ team_id: "t1", name: "Pythons", w: 1, l: 0, t: 0, games: 1, closest: [9.4, 1, 6], ...base }] }))).toBeNull();
    const m = simRivalryModel(arc({ rivals_since: { season_no: 1, week: 1 }, rivals: [
      { team_id: "t1", name: "Pythons", w: 1, l: 1, t: 0, games: 2, closest: [9.4, 1, 6], ...base },
      { team_id: "t3", name: "Scaries", w: 1, l: 0, t: 0, games: 1, closest: [2, 1, 2], ...base },
    ] }))!;
    expect(m.series).toBe("Series tied 1-1");
    expect(m.chips).toEqual(["2 meetings", "Closest game 9.4 pts"]);
    expect(m.since).toBe("Head to head recorded since Season 1, Week 1");
  });
});

describe("game day", () => {
  const recap = {
    week: 6, kind: "regular", round: null, scores: [], season_complete: false, champion: null, next_week: 7,
    standings: [{ rank: 1, team_id: "t2", name: "Handcuff Heroes", is_you: true, wins: 5, losses: 1, ties: 0, pf: 700, pa: 600, streak: "W4", rank_prev: 3, rank_delta: 2 }],
    your_game: {
      opponent_id: "t1", opponent_name: "Prime Time Pythons", your_pts: 128.6, opp_pts: 119.2, result: "win", efficiency: 0.92, win_prob: 0.68,
      starters: [
        { slot: "WR", player: { id: "a", name: "Ja'Marr Chase", pos: "WR", team: "CIN" }, pts: 31.4, proj: 19.3, flag: null, stats: { rec: 11, rec_yds: 154 } },
        { slot: "QB", player: { id: "b", name: "Josh Allen", pos: "QB", team: "BUF" }, pts: 29.2, proj: 23.8, flag: null },
        { slot: "RB", player: { id: "c", name: "Jonathan Taylor", pos: "RB", team: "IND" }, pts: 12, proj: 16.8, flag: null },
        { slot: "TE", player: { id: "d", name: "Out Guy", pos: "TE", team: "X" }, pts: 0, proj: 8, flag: "out" },
      ],
    },
  } as unknown as SimWeekRecap;
  it("builds the scoreboard, win chance, top three, top performance and chips from the recap", () => {
    const d = simGameDayModel(recap, "t2")!;
    expect(d).toMatchObject({ result: "win", headline: "VICTORY", winPct: 68, margin: "Beat Prime Time Pythons by 9.4", record: "5-1 · #1" });
    expect(d.performers.map((p) => p.starter.player!.name)).toEqual(["Ja'Marr Chase", "Josh Allen", "Jonathan Taylor"]);
    expect(d.performers[0].delta).toBeCloseTo(12.1);
    expect(d.top!.line).toBe("11 rec · 154 rec yds · +12.1 vs projection");
    expect(d.chips).toEqual(["Climbed to #1", "92% lineup efficiency", "4 wins in a row"]);
  });
  it("leaves the win chance out for a recap saved before it was stored, and words a loss without red copy", () => {
    const old = { ...recap, your_game: { ...recap.your_game!, win_prob: undefined, result: "loss", your_pts: 100, opp_pts: 110 } } as unknown as SimWeekRecap;
    const d = simGameDayModel(old, "t2")!;
    expect(d.winPct).toBeNull();
    expect(d.headline).toBe("NEXT WEEK");
    expect(d.margin).toBe("Lost to Prime Time Pythons by 10.0");
    expect(simGameDayModel({ ...recap, your_game: null } as unknown as SimWeekRecap, "t2")).toBeNull();
  });
  it("fills the existing season-review share card with the week", () => {
    const m = simWeekShareModel(recap, "Handcuff Heroes", "t2")!;
    expect(m).toMatchObject({ title: "Week 6 result", letter: "W", gradeTone: "success", headline: "Victory", subline: "128.6 to 119.2 · Beat Prime Time Pythons by 9.4" });
    expect(m.highlights.map((h) => h.label)).toEqual(["Top performance", "Lineup efficiency"]);
    expect(m.highlights[0].player).toMatchObject({ name: "Ja'Marr Chase", pos: "WR" });
  });
  it("words the share headline Loss in the regular season and Eliminated in the playoffs, never Next week", () => {
    const lost = { ...recap, your_game: { ...recap.your_game!, result: "loss", your_pts: 100, opp_pts: 110 } } as unknown as SimWeekRecap;
    expect(simWeekShareModel(lost, "Handcuff Heroes", "t2")!.headline).toBe("Loss");
    const out = simWeekShareModel({ ...lost, kind: "playoff" } as unknown as SimWeekRecap, "Handcuff Heroes", "t2")!;
    expect(out.headline).toBe("Eliminated");
    expect(simWeekShareModel({ ...recap, kind: "playoff" } as unknown as SimWeekRecap, "Handcuff Heroes", "t2")!.headline).toBe("Victory");
  });
});
