import { describe, expect, it } from "vitest";

import { buildReviewShareModel, buildSimReviewSections, reviewAwardTally, reviewDecisionCard, reviewSectionParts, reviewSignedDelta } from "./simReview";

const player = { id: "1", name: "Jalen Coker", pos: "WR", team: "CAR", headshot_id: "1" };
const review = {
  season_stats: [{ key: "ppg", label: "Points per game", value: "97.5" }, { key: "high", label: "Best week", value: "168", tone: "good" }],
  awards: [
    { key: "best_trade", kind: "trade", tone: "good", label: "Best trade", headline: "Week 3 trade", players: [{ ...player, role: "get" }], delta: { value: 42.3, unit: "pts" }, detail: "d", outcome: "Won the deal" },
    { key: "injury_cost", kind: "injury", tone: "bad", label: "Injury", headline: "Missed 9 weeks", players: [player], delta: { value: -108, unit: "pts" } },
    { key: "best_pick", kind: "draft", tone: "good", label: "Best pick", headline: "Round 10", players: [player], delta: { value: -4, unit: "adp" } },
  ],
  injuries: { your_injuries: 3, weeks_missed: 9, points_lost: 108 },
  rank_journey: [{ week: 1, rank: 5, wins: 1, losses: 0 }, { week: 2, rank: 2, wins: 2, losses: 0 }],
  team_count: 12,
  champion_path: { name: "Team", seed: 1, total_rounds: 3, is_you: false, rounds: [{ round: 1, bye: true }, { round: 2, opponent: "X", opponent_seed: 5, pts: 100, opp_pts: 90, won: true }] },
  leaders: { league: [{ pos: "QB", rows: [{ player, pts: 300, ppg: 20, team_name: "T", is_you: true }] }], yours: [{ label: "Passing yards", rows: [{ player, value: 3000 }] }] },
  games: { closest_yours: [{ home: "A", away: "B", home_pts: 100, away_pts: 99.5, margin: 0.5, week: 4, kind: "regular", is_yours: true, you_won: true }], closest_league: [] },
};

describe("buildSimReviewSections", () => {
  it("returns nothing for a result with no review and no decisions", () => {
    expect(buildSimReviewSections({})).toEqual([]);
    expect(buildSimReviewSections({ review: "bad", decisions: 3 })).toEqual([]);
  });

  it("maps the backend review into typed sections with tones", () => {
    const sections = buildSimReviewSections({ review, decisions: [{ kind: "lineup", title: "Week 2: 49.9 points sat on your bench", detail: "x", players: [{ ...player, role: "bench" }], impact: { season_value: -0.8 } }] });
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["stats", "decisions", "moves", "injuries", "champion-path", "journey", "leaders", "your-leaders", "closest-yours"]);
    const moves = sections.find((s) => s.id === "moves");
    expect(moves?.kind === "cards" && moves.cards[0].delta).toEqual({ text: "+42.3 pts", tone: "success" });
    expect(moves?.kind === "cards" && moves.cards[1].delta?.text).toBe("-4 vs ADP");
    const decisions = sections.find((s) => s.id === "decisions");
    expect(decisions?.kind === "cards" && decisions.cards[0]).toMatchObject({ glyph: "lineup", tone: "warning", delta: { text: "-49.9 pts", tone: "warning" } });
    const path = sections.find((s) => s.id === "champion-path");
    expect(path?.kind === "path" && path.steps.map((s) => s.label)).toEqual(["Round 1", "Semifinal"]);
  });

  it("skips malformed rows instead of throwing", () => {
    const sections = buildSimReviewSections({ review: { awards: [null, 3, { kind: "trade" }], leaders: { league: [{ rows: [{ player: null }] }] } } });
    expect(sections).toEqual([]);
  });

  it("formats signed deltas and share models", () => {
    expect(reviewSignedDelta(-3.04, "pts")).toEqual({ text: "-3 pts", tone: "warning" });
    expect(reviewDecisionCard({ title: "t" }, 0)?.glyph).toBe("trade");
    const model = buildReviewShareModel({ letter: "B", gradeTone: "accent", headline: "h", sections: buildSimReviewSections({ review }) });
    expect(model.highlights).toHaveLength(3);
    expect(model.stats[0]).toEqual({ label: "Points per game", value: "97.5" });
  });
});

describe("decision cards never draw a zero part", () => {
  const card = (impact: Record<string, unknown>) => reviewDecisionCard({ kind: "waiver", title: "t", detail: "d", impact: { season_value: 1, ...impact } }, 0);

  it("draws wins and points only when they moved", () => {
    expect(card({ wins: 2, points_per_game: 0.02 })?.delta?.text).toBe("+2 W");
    expect(card({ wins: 0, points_per_game: -1.34 })?.delta?.text).toBe("-1.3 PPG");
    expect(card({ wins: -1, points_per_game: -2.5 })?.delta?.text).toBe("-1 W · -2.5 PPG");
    expect(card({ wins: 1, points_per_game: 0.1 })?.delta?.text).toBe("+1 W · +0.1 PPG");
  });

  it("draws nothing for a decision with no visible change", () => {
    expect(card({ wins: 0, points_per_game: 0.04 })?.delta).toBeNull();
    expect(card({ wins: 0, points_per_game: 0 })?.delta).toBeNull();
  });
});

describe("weekly award tally", () => {
  const tally = {
    weeks_counted: 3, weeks_total: 14,
    awards: [
      { key: "player_of_week", total: 3, holders: [{ id: "1", team_id: "a", team_name: "Ghosts", player, count: 2, weeks: [1, 3], is_you: false }, { id: "2", team_id: "b", team_name: "Pirates", player: { ...player, id: "2", name: "Amon-Ra St. Brown" }, count: 1, weeks: [4], is_you: true }] },
      { key: "best_manager", total: 3, holders: [{ id: "b", team_id: "b", team_name: "Pirates", player: null, count: 2, weeks: [3, 4], is_you: true }] },
      { key: "mystery", total: 1, holders: [{ id: "x", team_name: "X", count: 1, weeks: [1] }] },
    ],
  };

  it("builds one section with short player names, team names and the weeks", () => {
    const sec = reviewAwardTally(tally);
    expect(sec?.kind === "tally" && sec.groups.map((g) => g.title)).toEqual(["Player of the week", "Best manager"]);
    const g = sec?.kind === "tally" ? sec.groups : [];
    expect(g[0].rows.map((r) => [r.name, r.count, r.sub])).toEqual([["J. Coker", 2, "Weeks 1, 3"], ["A. Brown", 1, "Week 4"]]);
    expect(g[1].rows[0]).toMatchObject({ name: "Pirates", count: 2, isYou: true });
    expect(sec?.note).toBe("Counted from the 3 of 14 weeks with stored awards.");
    expect(sec && reviewSectionParts(sec)[0].text).toBe("Player of the week J. Coker 2");
  });

  it("says nothing was missing when every week is counted, and is absent for old or empty saves", () => {
    expect(reviewAwardTally({ ...tally, weeks_counted: 14 })?.note).toBe("Added up from every week of the season.");
    expect(reviewAwardTally(null)).toBeNull();
    expect(reviewAwardTally({ weeks_counted: 0, awards: [] })).toBeNull();
    expect(buildSimReviewSections({ review: { award_tally: tally } }).map((s) => s.id)).toEqual(["weekly-awards"]);
    expect(buildSimReviewSections({ review: {} })).toEqual([]);
  });
});

describe("missed swaps on a lineup decision", () => {
  const who = (id: string, pts: number) => ({ id, name: id, pos: "WR", team: "KC", pts });
  const swap = (n: number, gain: number) => ({ in: who(`in${n}`, 10 + gain), out: n === 2 ? null : who(`out${n}`, 10), gain });
  it("shows three swaps with both scores and adds the rest up, so the card sums to its headline", () => {
    const card = reviewDecisionCard({ kind: "lineup", title: "Week 5: 21.0 points sat on your bench", players: [], swaps: [swap(1, 9), swap(2, 6), swap(3, 3), swap(4, 2), swap(5, 1)] }, 0);
    expect(card?.swaps?.map((s) => [s.in.name, s.inPts, s.out?.name ?? null, s.outPts, s.gain])).toEqual([["in1", "19.0", "out1", "10.0", "+9.0"], ["in2", "16.0", null, "0.0", "+6.0"], ["in3", "13.0", "out3", "10.0", "+3.0"]]);
    expect(card?.swapsMore).toBe("2 more swaps: +3.0 pts");
  });
  it("an older answer without swaps still draws", () => {
    expect(reviewDecisionCard({ kind: "lineup", title: "t" }, 0)).toMatchObject({ swaps: [], swapsMore: null });
  });
});
