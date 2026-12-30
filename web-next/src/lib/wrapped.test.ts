import { describe, expect, it } from "vitest";

import { normalizeWrappedDeck, wrappedGradeTone, wrappedMoreLabel, wrappedShareModel, wrappedShareText, wrappedShortName, wrappedView, type WrappedCard } from "./wrapped";

const P = { id: "1", headshot_id: "1", name: "Marcus Hale", pos: "RB", team: "MIA" };
const card = (id: string, data: Record<string, unknown> | null, extra: Partial<WrappedCard> = {}): WrappedCard => ({ id, eyebrow: "E", title: "T", sub: null, pro: false, locked: false, data, ...extra });

describe("wrapped lib", () => {
  it("shortens names to J. Surname and keeps suffixes", () => {
    expect(wrappedShortName("Jalen Pruitt")).toBe("J. Pruitt");
    expect(wrappedShortName("Marvin Harrison Jr.")).toBe("M. Harrison Jr.");
    expect(wrappedShortName("Kyle")).toBe("Kyle");
    expect(wrappedShortName(null)).toBe("");
  });

  it("never colors a grade red", () => {
    for (const g of ["A", "B-", "C", "D", "F", "-"]) expect(["good", "warm", "neutral"]).toContain(wrappedGradeTone(g));
    expect(wrappedGradeTone("B+")).toBe("good");
  });

  it("parses a deck defensively and drops junk", () => {
    expect(normalizeWrappedDeck(null)).toBeNull();
    expect(normalizeWrappedDeck({ cards: [] })).toBeNull();
    const deck = normalizeWrappedDeck({ kind: "real", partial: true, season_label: "2026", team_name: "Comets", cards: [{ id: "intro", data: { record: "9-5" } }, { nope: 1 }] });
    expect(deck?.cards).toHaveLength(1);
    expect(deck?.kind).toBe("real");
  });

  it("bust card carries the why and a signed number", () => {
    const v = wrappedView(card("bust", { player: P, projected: 168, actual: 115.6, over_proj: -52.4, why: "Missed 5 games: hamstring" }));
    expect(v.kind).toBe("hero");
    if (v.kind === "hero") {
      expect(v.hero).toBe("-52.4");
      expect(v.rows.map((r) => r.value)).toEqual(["168.0", "115.6", "Missed 5 games: hamstring"]);
    }
  });

  it("a locked card has a teaser and no data", () => {
    const v = wrappedView(card("trades", null, { locked: true, pro: true }));
    expect(v).toEqual({ kind: "locked", teaser: expect.stringContaining("track record") });
  });

  it("builds share text with the team and season", () => {
    const model = wrappedShareModel(card("luck", { actual_wins: 9, expected_wins: 10.6, diff: -1.6, games: 14 }, { title: "You deserved better" }), { season_label: "Sim Season 1", team_name: "Lake City Comets" });
    const text = wrappedShareText(model);
    expect(text).toContain("You deserved better");
    expect(text).toContain("-1.6 wins vs expected");
    expect(text).toContain("Lake City Comets");
  });

  it("mvp over_proj is optional (real leagues have no projection)", () => {
    const v = wrappedView(card("mvp", { player: P, pts: 200, over_proj: null, ppg: 14.3, best: { week: null, pts: 30 }, share: 12 }));
    if (v.kind === "hero") expect(v.chip).toBeNull();
  });

  it("draft report cards: rounds, pick rows with a grade, value pair, summary", () => {
    const rounds = wrappedView(card("watch_draft", { grade: "B+", then: "B", rounds: [{ round: 1, actual: 214, expected: 198 }, { round: 2, actual: 163, expected: 171 }] }));
    expect(rounds.kind).toBe("rounds");
    if (rounds.kind === "rounds") expect(rounds.rows[0]).toMatchObject({ label: "Round 1", max: 214 });
    const busts = wrappedView(card("watch_busts", { rows: [{ player: P, text: "Rd 2, #17 · Missed 5 games: hamstring", grade: "D+", delta: -52.4 }] }));
    expect(busts.kind === "picks" && busts.rows[0]).toMatchObject({ grade: "D+", delta: "-52.4" });
    const stung = wrappedView(card("watch_whatif", { rows: [{ player: P, text: "Went right after G. Moreau", delta: 48, grade: null }] }));
    expect(stung.kind === "picks" && stung.rows[0].delta).toBe("+48 pts");
    const pair = wrappedView(card("watch_value", { steal: { player: P, text: "Round 5, pick 53 · finished RB14", delta: 38.9 }, reach: { player: P, text: "Round 4, pick 41 · finished WR48", delta: -31 } }));
    expect(pair.kind === "valuepair" && pair.items.map((i) => i.label)).toEqual(["The steal", "The reach"]);
    const summary = wrappedView(card("watch_standing", { grade: "B+", rows: [{ label: "Best pick", value: "O. Tillery", tone: "good" }] }));
    expect(summary.kind === "summary" && summary.rows[0].tone).toBe("good");
  });

  it("the rival card formats a head-to-head and falls back to a closest matchup share model", () => {
    const v = wrappedView(card("rival", { opponent: "Hawks", meetings: 2, wins: 1, losses: 1, ties: 0, my_pts: 200.5, their_pts: 199, closest_win: { week: 4, margin: 0.8 }, closest_loss: null }));
    expect(v).toMatchObject({ kind: "rival", opponent: "Hawks", record: "1-1", myPts: "200.5", theirPts: "199.0", closestWin: "0.8 in Wk 4", closestLoss: null });
    const m = wrappedShareModel(card("rival", { opponent: "Hawks", meetings: 1, wins: 0, losses: 1, ties: 0, my_pts: 90, their_pts: 91, closest_win: null, closest_loss: { week: 3, margin: 1 } }), { season_label: "2026", team_name: "Comets" });
    expect(m.headline).toBe("0-1");
    expect(m.unit).toBe("closest matchup");
    expect(m.rows.map((r) => r.label)).toEqual(["Your points", "Hawks", "Closest loss"]);
    expect(wrappedView(card("rival", { meetings: 0 })).kind).toBe("locked");
  });

  it("bench, playoff and best-move cards reuse the shared views for the single-card share image", () => {
    const bench = card("bench", { left_total: 86.4, per_week: 6.2, weeks: 14, started_pct: 94, cost_wins: 2, miss: { player: P, week: 9, pts: 24.6 } });
    const v = wrappedView(bench);
    expect(v).toMatchObject({ kind: "hero", hero: "86.4", unit: "pts", chip: "94% of your best lineup" });
    if (v.kind === "hero") {
      expect(v.rows).toEqual([{ label: "Per week", value: "6.2 pts" }, { label: "Weeks it cost a win", value: "2" }]);
      expect(v.foot).toBe("Wk 9 · sat on your bench and scored 24.6");
    }
    expect(wrappedShareModel(bench, { season_label: "2026", team_name: "Comets" }).players).toHaveLength(1);
    expect(wrappedView(card("bench", { left_total: null })).kind).toBe("locked");
    const po = wrappedView(card("playoffs", { seed: 3, outcome: "Won the title", rounds: [{ week: 16, round: "Semifinal", result: "win", pts: 132.4, opp_pts: 118.9, opponent: "Ghosts" }, { week: 17, round: "Bye", result: "bye" }] }));
    expect(po.kind === "blocks" && po.blocks.map((b) => [b.label, b.badge, b.hero, b.tone])).toEqual([["Semifinal", "Win · Wk 16", "132.4", "good"]]);
    expect(wrappedView(card("playoffs", { rounds: [] })).kind).toBe("locked");
    const trade = wrappedView(card("bestmove", { type: "trade", week: 5, net: 58.3, grade: "A", got: [P], sent: [] }));
    expect(trade.kind === "trades" && trade.sides[0]).toMatchObject({ grade: "A", week: 5, net: "+58.3 pts net" });
    const pick = wrappedView(card("bestmove", { type: "pickup", week: 3, net: 41, player: P, dropped: null }));
    expect(pick).toMatchObject({ kind: "hero", hero: "+41.0", chip: "Pickup Wk 3" });
  });
});

import { wrappedSeasonStats } from "./wrapped";

describe("wrappedSeasonStats", () => {
  const bench = { left_total: 58.4, per_week: 4.2, weeks: 14, cost_wins: 2, your_points: 1624.8, best_possible: 1683.2, top_misses: [{ player: P, week: 6, slot: "WR", pts: 19.4 }], week_rows: [{ week: 1, pts: 100, best: 110.5, left: 10.5 }] };
  it("reads the bench and luck cards, including the added fields", () => {
    const v = wrappedSeasonStats({ team_name: "Dogs", cards: [card("bench", bench), card("luck", { actual_wins: 9, expected_wins: 7, diff: 2, games: 14 })] });
    expect(v.sub).toBe("14 weeks played");
    expect(v.bench?.yourPoints).toBe("1624.8");
    expect(v.bench?.bestPossible).toBe("1683.2");
    expect(v.bench?.misses[0]).toMatchObject({ gain: "+19.4", line: "Week 6, sat on your bench, WR" });
    expect(v.bench?.weeks[0].left).toBe("10.5");
    expect(v.luck).toMatchObject({ chip: "+2.0 wins", chipTone: "good" });
  });
  it("never invents: no cards, locked cards, an older payload, a negative diff", () => {
    expect(wrappedSeasonStats({ team_name: "T", cards: [] })).toMatchObject({ bench: null, luck: null });
    expect(wrappedSeasonStats({ team_name: "T", cards: [card("bench", bench, { locked: true })] }).bench).toBeNull();
    const old = wrappedSeasonStats({ team_name: "T", cards: [card("bench", { left_total: 5, per_week: 1, weeks: 5, cost_wins: 0 })] });
    expect(old.bench?.yourPoints).toBeNull();
    expect(old.bench?.misses).toEqual([]);
    expect(wrappedSeasonStats({ team_name: "T", cards: [card("luck", { actual_wins: 5, expected_wins: 7, diff: -2 })] }).luck?.chipTone).toBe("neutral");
  });
});

describe("wrappedMoreLabel", () => {
  it("counts the players a slide had no room for", () => {
    expect(wrappedMoreLabel(4, 2)).toBe("+2 more");
    expect(wrappedMoreLabel(3, 2)).toBe("+1 more");
    expect(wrappedMoreLabel(2, 2)).toBeNull();
    expect(wrappedMoreLabel(1, 2)).toBeNull();
  });
});
