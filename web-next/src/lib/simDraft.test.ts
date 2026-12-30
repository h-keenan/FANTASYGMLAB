import { describe, expect, it } from "vitest";

import { compactSummaryText } from "./compactModule";
import {
  SIM_DRAFT_SORTS,
  simCycleSort,
  simRookieMiniBoard,
  simRookieRecentChips,
  simRookieSummaryParts,
  simDraftMiniBoard,
  simDraftMiniWindow,
  simDraftSummaryParts,
  simBoardProjection,
  simDraftAdpDelta,
  simDraftBarModel,
  simDraftBestByPosition,
  simDraftBoardGrid,
  simDraftNeedPills,
  simDraftNextPickLabel,
  simDraftProgress,
  simDraftRecentPicks,
  simDraftMeta,
  simDraftRowChips,
  simListStats,
  simDraftTeamEmblem,
  simDraftSurvival,
  simRecentPickCards,
  simRookieRecentCards,
} from "./simDraft";
import type { SimDraftPick, SimGamePlayer } from "./simGame";

const p = (id: string, pos: SimGamePlayer["pos"], over: Partial<SimGamePlayer> = {}): SimGamePlayer =>
  ({ id, name: id, pos, team: "KC", age: 25, adp: 5, value: 1, projection: 1, floor: 0, ceiling: 2, status: "healthy", out_weeks: 0, bye_week: 9, ...over }) as SimGamePlayer;
const pk = (no: number, round: number, team: string): SimDraftPick => ({ pick_no: no, round, team_id: team, player: p(`p${no}`, "RB"), adp: null, value_over_adp: null, auto: false });

describe("simDraft helpers", () => {
  it("computes round/pick progress", () => {
    const pr = simDraftProgress({ pick_no: 16, total_picks: 168, status: "in_progress" }, 12);
    expect(pr).toMatchObject({ round: 2, pickInRound: 4, totalRounds: 14, made: 15 });
    expect(simDraftProgress({ pick_no: 169, total_picks: 168, status: "complete" }, 12).fraction).toBe(1);
  });
  it("orders recent picks newest first", () => {
    expect(simDraftRecentPicks([pk(1, 1, "a"), pk(3, 1, "c"), pk(2, 1, "b")], 2).map((x) => x.pick_no)).toEqual([3, 2]);
  });
  it("builds team emblems", () => {
    expect(simDraftTeamEmblem("Dynasty Dogs (you)")).toBe("DD");
    expect(simDraftTeamEmblem("Rivals")).toBe("RI");
    expect(simDraftTeamEmblem("")).toBe("?");
  });
  it("labels the countdown", () => {
    const base = { status: "in_progress" as const, on_the_clock: { team_id: "1", name: "x", is_you: false }, picks_until_you: 4, your_pick_numbers: [3, 20], pick_no: 16 };
    expect(simDraftNextPickLabel(base)).toEqual({ label: "4", detail: "picks until yours (#20)" });
    expect(simDraftNextPickLabel({ ...base, on_the_clock: { team_id: "1", name: "x", is_you: true } }).label).toBe("Now");
    expect(simDraftNextPickLabel({ ...base, status: "complete" }).label).toBe("Done");
  });
  it("picks best by position", () => {
    const out = simDraftBestByPosition([p("a", "WR"), p("b", "RB"), p("c", "WR")], ["QB", "RB", "WR"]);
    expect(out.map((x) => x.player?.id ?? null)).toEqual([null, "b", "a"]);
  });
  it("colors needs", () => {
    const slots = ["QB", "RB", "RB", "WR", "FLEX"] as never;
    const tones = Object.fromEntries(simDraftNeedPills([p("a", "RB")], slots).map((n) => [n.pos, n.tone]));
    expect(tones).toMatchObject({ QB: "warning", RB: "warning", WR: "warning", TE: "muted" });
  });
  it("flags steals and reaches against the clock", () => {
    expect(simDraftAdpDelta(10, 16)).toEqual({ delta: 6, label: "+6", tone: "success" });
    expect(simDraftAdpDelta(40, 16)).toEqual({ delta: -24, label: "-24", tone: "warning" });
    expect(simDraftAdpDelta(15, 16)).toBeNull();
    expect(simDraftAdpDelta(null, 16)).toBeNull();
  });
  it("shows a chip only for an out player", () => {
    expect(simDraftRowChips(p("a", "RB"))).toEqual([]);
    expect(simDraftRowChips(p("a", "RB", { status: "out", out_weeks: 4 }))).toEqual([{ key: "out", label: "Out 4w", tone: "danger" }]);
  });
  it("always shows the bye week; warns only when it is in the next 3 game weeks", () => {
    const byeOf = (over: Partial<SimGamePlayer>, week = 0) => simDraftMeta(p("a", "WR", over), week).find((x) => x.key === "bye");
    expect(byeOf({ bye_week: 9 })).toEqual({ key: "bye", text: "Bye 9", tone: undefined });
    expect(byeOf({ bye_week: 3 })?.tone).toBe("warning");
    expect(byeOf({ bye_week: 4 })?.tone).toBeUndefined();
    expect(byeOf({ bye_week: 7 }, 6)?.tone).toBe("warning");
    expect(byeOf({ bye_week: 5 }, 6)?.tone).toBeUndefined();
    expect(simDraftMeta(p("a", "WR", { bye_week: null }))).not.toContainEqual(expect.objectContaining({ key: "bye" }));
  });
  it("meta line: team, age (a tenth when sent), bye (rookie is a glyph badge)", () => {
    expect(simDraftMeta(p("a", "WR", { age: 24 })).map((x) => x.text)).toEqual(["KC", "Age 24", "Bye 9"]);
    expect(simDraftMeta({ ...p("a", "WR", { age: 24 }), age_decimal: 24.34 }).map((x) => x.text)[1]).toBe("Age 24.3");
    expect(simDraftMeta(p("a", "WR", { age: 21, status: "out", out_weeks: 1 })).map((x) => x.text)).toEqual(["KC", "Age 21", "Bye 9"]);
  });
  it("list stats show the player's overall as a letter grade, never a bare value", () => {
    const keys = (stats: ReturnType<typeof simListStats>) => stats.map((x) => x.key);
    const stats = simListStats({ ...p("a", "RB"), grade: "A" });
    expect(keys(stats)).toEqual(["proj", "ovr", "adp"]);
    expect(stats.find((x) => x.key === "ovr")).toMatchObject({ label: "Grade", grade: { grade: "A" } });
    expect(stats.some((x) => /^val/i.test(x.label))).toBe(false);
    // no grade (thin position pool, a pick or an older server): the column keeps its footprint, no made-up letter
    expect(simListStats({ ...p("a", "RB"), grade: null }).find((x) => x.key === "ovr")?.grade).toBeNull();
  });
  it("never shows the model's trade value, even when the player carries one", () => {
    const stats = simListStats({ ...p("a", "RB"), grade: "A" }, { adp: false });
    expect(stats.map((x) => x.key)).toEqual(["proj", "ovr"]);
    expect(stats.some((x) => /value/i.test(x.label))).toBe(false);
  });
  it("builds a rounds x teams grid keyed by team", () => {
    const grid = simDraftBoardGrid(
      {
        total_picks: 4,
        teams: [{ team_id: "a", name: "A", is_you: true }, { team_id: "b", name: "B", is_you: false }],
        order: [{ pick_no: 1, round: 1, team_id: "a" }, { pick_no: 2, round: 1, team_id: "b" }, { pick_no: 3, round: 2, team_id: "b" }, { pick_no: 4, round: 2, team_id: "a" }],
        picks: [pk(1, 1, "a"), pk(2, 1, "b")],
      },
      2,
    );
    expect(grid.teams.map((t) => t.team_id)).toEqual(["a", "b"]);
    expect(grid.rows[1].map((c) => c.pickNo)).toEqual([4, 3]);
    expect(grid.rows[0][0].pick?.pick_no).toBe(1);
    expect(grid.rows[1][0].pick).toBeNull();
  });
  it("list stats show a letter grade, never a number, and no edge chip", () => {
    const stats = simListStats({ status: "healthy", projection: 12, ros_mean: 12, adp: 30, grade: "B+", grade_range: ["B", "A-"], grade_uncertain: true } as never);
    expect(stats.map((x) => x.key)).toEqual(["proj", "ovr", "adp"]);
    const ovr = stats.find((x) => x.key === "ovr")!;
    expect(ovr.grade?.grade).toBe("B+");
    expect(ovr.rating).toBeUndefined();
    expect(simListStats({ status: "healthy", projection: 5, ros_mean: 5, adp: null } as never).find((x) => x.key === "ovr")?.grade).toBeNull();
  });
  it("shows an injured player's per-game projection instead of 0.0", () => {
    expect(simBoardProjection({ status: "out", projection: 0, ros_mean: 17.4 })).toEqual({ value: 17.4, discounted: true });
    expect(simBoardProjection({ status: "healthy", projection: 12.1, ros_mean: 12.1 })).toEqual({ value: 12.1, discounted: false });
    expect(simBoardProjection({ status: "out", projection: 0 })).toEqual({ value: 0, discounted: false });
  });
});

describe("draft summary line, mini board and sorts", () => {
  const draft = (over = {}) => ({ status: "in_progress", pick_no: 2, total_picks: 192, on_the_clock: { team_id: "3", is_you: true }, picks_until_you: 0, your_pick_numbers: [2], ...over }) as never;
  const needs = [
    { pos: "QB", have: 0, starters: 1, tone: "warning" },
    { pos: "RB", have: 0, starters: 2, tone: "warning" },
    { pos: "WR", have: 2, starters: 2, tone: "success" },
  ] as never;
  it("on the clock: ONE short line (round/pick, you're up); needs are chips and progress lives on the board; no countdown or model number", () => {
    const text = compactSummaryText(simDraftSummaryParts(draft(), 12, needs));
    expect(text).toBe("R1 P2 · You're up");
    expect(text).not.toMatch(/value/i);
  });
  it("waiting: how far away your pick is", () => {
    const text = compactSummaryText(simDraftSummaryParts(draft({ on_the_clock: { team_id: "9", is_you: false }, picks_until_you: 3, your_pick_numbers: [5] }), 12, needs));
    expect(text).toMatch(/^R1 P2 · 3 picks until yours \(#5\)/);
  });
  it("complete", () => {
    expect(compactSummaryText(simDraftSummaryParts(draft({ status: "complete" }), 12, needs))).toBe("Draft complete");
  });
  it("mini board: position-coloured cells, your column, the clock slot, and a round window", () => {
    const mini = simDraftMiniBoard(
      {
        total_picks: 4, status: "in_progress", pick_no: 2,
        teams: [{ team_id: "a", name: "A", is_you: true }, { team_id: "b", name: "B", is_you: false }],
        order: [{ pick_no: 1, round: 1, team_id: "a" }, { pick_no: 2, round: 1, team_id: "b" }, { pick_no: 3, round: 2, team_id: "b" }, { pick_no: 4, round: 2, team_id: "a" }],
        picks: [pk(1, 1, "a")],
      } as never,
      2,
    );
    expect(mini.rows[0][0]).toMatchObject({ pos: expect.any(String), you: true, clock: false });
    expect(mini.rows[0][1]).toMatchObject({ pos: null, clock: true });
    expect(simDraftMiniWindow([[1], [2], [3], [4], [5], [6]], 5).rows.map((r) => r[0])).toEqual([3, 4, 5, 6]);
    expect(simDraftMiniWindow([[1], [2]], 1).rows.length).toBe(2);
  });
  it("sorts are ADP, Proj and OVR: never the model's value", () => {
    expect(SIM_DRAFT_SORTS.map((s) => s.label)).toEqual(["ADP", "Proj", "Grade"]);
    expect(simCycleSort("adp")).toBe("projection");
    expect(simCycleSort("overall")).toBe("adp");
  });
});

describe("rookie draft summary, mini board and recent chips", () => {
  const row = (n: number, round: number, made: boolean, yours = false) => ({ n, round, pick: `p${n}`, is_yours: yours, made: made ? { id: `i${n}`, name: `Zed Name${n}`, pos: "WR" } : null });
  it("collapsed clock line", () => {
    const clock = { round: 1, n: 4, team_name: "Rivals" };
    expect(compactSummaryText(simRookieSummaryParts({ on_clock: clock, your_turn: true, total: 48, pick_index: 3, available_count: 31 }, 2))).toBe("R1 P4/48 · You pick now · 31 rookies left · 2 picks to make");
    expect(compactSummaryText(simRookieSummaryParts({ on_clock: clock, your_turn: false, total: 48, pick_index: 3, available_count: 1 }, 0))).toBe("R1 P4/48 · Rivals is up · 1 rookie left");
    expect(compactSummaryText(simRookieSummaryParts({ on_clock: null, your_turn: false, total: 48, pick_index: 48, available_count: 0 }, 0))).toBe("Rookie draft complete");
  });
  it("mini board groups by round and rings the pick on the clock; recent chips are newest first", () => {
    const order = [row(1, 1, true), row(2, 1, false, true), row(3, 2, false)];
    const board = simRookieMiniBoard(order, "p2");
    expect(board.map((r) => r.length)).toEqual([2, 1]);
    expect(board[0][0].pos).toBe("WR");
    expect(board[0][1]).toMatchObject({ clock: true, you: true });
    expect(simRookieRecentChips(order)).toEqual([{ key: "p1", label: "#1 Name1 WR", pos: "WR" }]);
  });
});

describe("simDraftBarModel (pinned bar with the best-available avatar)", () => {
  const needs = [{ pos: "RB" as const, have: 0, starters: 2, tone: "warning" as const }, { pos: "QB" as const, have: 1, starters: 1, tone: "success" as const }];
  it("carries avatar id, position, ADP and the letter grade, never a rating", () => {
    const model = simDraftBarModel({ name: "Jahmyr Gibbs", pos: "RB", team: "DET", adp: 5.1, headshot_id: "9509", grade: "A-" }, needs);
    expect(model).toMatchObject({ playerId: "9509", position: "RB", adp: "ADP 5", grade: "A-", fit: "Fills your RB need" });
    expect(JSON.stringify(model)).not.toMatch(/overall|value/i);
  });
  it("no grade and no need stay null instead of being invented", () => {
    const model = simDraftBarModel({ name: "Q", pos: "QB", team: null, adp: null }, needs);
    expect(model).toMatchObject({ playerId: null, adp: null, grade: null, fit: null });
  });
});

describe("recent pick cards and who survives to your pick", () => {
  const mk = (n: number, pos: SimGamePlayer["pos"], team = "t2"): SimDraftPick => ({ pick_no: n, round: 1, team_id: team, player: p(`p${n}`, pos, { name: `First Last${n}`, grade: "B+" as SimGamePlayer["grade"] }), adp: n, value_over_adp: 0, auto: true });
  const teams = [{ team_id: "t1", name: "Me", is_you: true }, { team_id: "t2", name: "Rivals", is_you: false }];

  it("builds newest-first cards with the picking team, avatar id and letter grade, no number", () => {
    const cards = simRecentPickCards({ picks: [mk(1, "RB"), mk(2, "WR", "t1"), mk(3, "QB")], teams }, 2);
    expect(cards.map((c) => c.pickLabel)).toEqual(["#3", "#2"]);
    expect(cards[1].isYou).toBe(true);
    expect(cards[1].teamName).toBe("Me");
    expect(cards[0].grade?.grade).toBe("B+");
    expect(JSON.stringify(cards)).not.toMatch(/value|overall/i);
  });

  it("rookie cards come from the made slots, newest first", () => {
    const order = [
      { n: 1, round: 1, pick: "pick:2027:1:t1", is_yours: false, made: { id: "9", name: "A B", pos: "WR" } },
      { n: 2, round: 1, pick: "pick:2027:1:t2", is_yours: true, made: { id: "x", name: "C D", pos: "RB" } },
      { n: 3, round: 1, pick: "pick:2027:1:t3", is_yours: false, made: null },
    ];
    const cards = simRookieRecentCards(order);
    expect(cards.map((c) => c.pickLabel)).toEqual(["2027 · 1.02", "2027 · 1.01"]);
    expect(JSON.stringify(cards.map((c) => [c.pickLabel, c.aria]))).not.toMatch(/pick:/);
    expect(cards[1].player.headshotId).toBe("9");
    expect(cards[0].player.headshotId).toBeNull();
  });

  const base = { status: "in_progress" as const, pick_no: 4, your_pick_numbers: [12], on_the_clock: { team_id: "t2", name: "Rivals", is_you: false }, picks: [] as SimDraftPick[] };
  const needs = [{ pos: "RB", have: 0, starters: 2 }, { pos: "WR", have: 2, starters: 2 }] as unknown as ReturnType<typeof simDraftNeedPills>;

  it("sorts targets by public ADP against your next pick, needs first", () => {
    const s = simDraftSurvival(base, [p("a", "WR", { name: "Aa Wide", adp: 6 }), p("b", "RB", { name: "Bb Back", adp: 9 }), p("c", "RB", { name: "Cc Back", adp: 30 })], needs)!;
    expect(s.picksAway).toBe(8);
    expect(s.gone.map((x) => x.name)).toContain("Back");
    expect(s.there.map((x) => x.name)).toContain("Back");
    expect(s.text).toMatch(/8 picks before your #12/);
  });

  it("a position run moves its players toward gone", () => {
    const picks = [mk(1, "RB"), mk(2, "RB"), mk(3, "RB")];
    const quiet = simDraftSurvival({ ...base, picks: [] }, [p("a", "RB", { name: "Aa Back", adp: 10 })], needs)!;
    const run = simDraftSurvival({ ...base, picks }, [p("a", "RB", { name: "Aa Back", adp: 10 })], needs)!;
    expect(quiet.toss.length).toBe(1);
    expect(run.gone.length).toBe(1);
    expect(run.run).toEqual({ pos: "RB", count: 3 });
  });

  it("says nothing when you are on the clock, the draft is done, you have no pick left or no ADP is known", () => {
    const t = [p("a", "RB", { adp: 10 })];
    expect(simDraftSurvival({ ...base, on_the_clock: { team_id: "t1", name: "Me", is_you: true } }, t, needs)).toBeNull();
    expect(simDraftSurvival({ ...base, status: "complete" }, t, needs)).toBeNull();
    expect(simDraftSurvival({ ...base, pick_no: 13 }, t, needs)).toBeNull();
    expect(simDraftSurvival(base, [p("a", "RB", { adp: null })], needs)).toBeNull();
  });
});
