import { describe, expect, it } from "vitest";

import type { MatchupPositionEdge, MatchupRealStarter, MatchupResponse, MatchupSuggestedMove } from "./api";
import {
  edgeExplanation,
  formatSigned,
  lineupComparisonRows,
  lineupPlayerPoints,
  matchupVerdict,
  headToHeadShare,
  rowWinner,
  lineupTotals,
  moveOverLine,
  moveOverParts,
  moveSlotLabel,
  slotDisplayLabel,
} from "./matchupPresentation";

function edge(position: string, value: number, myCount = 1): MatchupPositionEdge {
  return {
    position,
    my_points: 10 + value,
    opponent_points: 10,
    edge: value,
    my_count: myCount,
    opponent_count: myCount,
    unmodeled: 0,
  };
}

function real(overrides: Partial<MatchupRealStarter>): MatchupRealStarter {
  return {
    player_id: "p",
    name: "Player",
    position: "RB",
    team: "SF",
    age: 25,
    status: "Active",
    injury_status: null,
    injury_label: "",
    tier: null,
    score: null,
    opportunity_label: null,
    overall_rating: null,
    actual_points: 0,
    projection: { status: "ok", point_estimate: 9.5, low: 7, high: 12, confidence: "medium", opponent: "SEA" },
    game_started: false,
    slot: "RB",
    ...overrides,
  };
}

function baseResponse(overrides: Partial<MatchupResponse>): MatchupResponse {
  return {
    ok: true,
    week: 7,
    my_team: null,
    opponent: null,
    comparison: null,
    real_comparison: null,
    win_probability: null,
    basis: "season_value",
    basis_label: "",
    reason: "",
    ...overrides,
  };
}

describe("formatSigned / slotDisplayLabel", () => {
  it("signs and rounds to one decimal", () => {
    expect(formatSigned(12.44)).toBe("+12.4");
    expect(formatSigned(-8.2)).toBe("-8.2");
    expect(formatSigned(0.01)).toBe("0.0");
  });

  it("compacts long slot names", () => {
    expect(slotDisplayLabel("SUPER_FLEX")).toBe("SF");
    expect(slotDisplayLabel("WR/RB")).toBe("W/R");
    expect(slotDisplayLabel("FLEX")).toBe("FLEX");
  });
});

describe("edgeExplanation (position edges)", () => {
  it("names the top strengths and weaknesses with their real numbers", () => {
    expect(edgeExplanation([edge("WR", 12.4, 3), edge("TE", 4.8), edge("QB", -2.1), edge("RB", -8.2, 2)])).toBe(
      "Your WRs (+12.4) and TE (+4.8) give you an edge, but your RBs (-8.2) and QB (-2.1) could be a problem.",
    );
  });

  it("uses singular agreement for one single-starter strength", () => {
    expect(edgeExplanation([edge("QB", 3), edge("WR", 0.4, 3)])).toBe(
      "Your QB (+3.0) gives you an edge, and no position trails by more than a point.",
    );
  });

  it("covers weakness-only and level matchups", () => {
    expect(edgeExplanation([edge("RB", -5, 2)])).toBe(
      "Your opponent is stronger at RBs (-5.0), and no position gives you more than a point.",
    );
    expect(edgeExplanation([edge("RB", 0.5, 2), edge("WR", -0.9, 3)])).toBe(
      "Every position is within a point either way.",
    );
    expect(edgeExplanation([])).toBeNull();
    expect(edgeExplanation(null)).toBeNull();
  });
});

describe("edgeExplanation (slot-based edges)", () => {
  const item = (position: string, value: number, mine: number, theirs: number, extra: Record<string, unknown> = {}) => ({
    position,
    my_points: 0,
    opponent_points: 0,
    edge: value,
    my_count: mine,
    opponent_count: theirs,
    unmodeled: 0,
    ...extra,
  });

  it("never calls a position a problem when starter counts differ (RB 4 v 2, WR 3 v 5)", () => {
    // Server shape: unequal positions folded into one flex block.
    const fromServer = [
      item("QB", 2.1, 1, 1, { matched: true, slot_group: "fixed" }),
      item("TE", 0.2, 1, 1, { matched: true, slot_group: "fixed" }),
      item("FLEX", 8.6, 7, 7, { matched: true, slot_group: "flex" }),
    ];
    const text = edgeExplanation(fromServer) ?? "";
    expect(text).not.toMatch(/WR/);
    expect(text).not.toMatch(/problem/);
    expect(text).toBe("Your QB (+2.1) gives you an edge. Flex: you +8.6.");
    // Older servers: raw per-position items with unequal counts are folded, not called out.
    const legacy = [item("RB", 23.4, 4, 2), item("QB", 2.1, 1, 1), item("TE", 0.1, 1, 1), item("WR", -14.8, 3, 5)];
    const legacyText = edgeExplanation(legacy) ?? "";
    expect(legacyText).not.toMatch(/WR/);
    expect(legacyText).not.toMatch(/problem/);
    expect(legacyText).toBe("Your QB (+2.1) gives you an edge. Flex: you +8.6.");
  });

  it("says plainly when you trail in flex, positive tone", () => {
    expect(edgeExplanation([item("RB", 1.5, 2, 2, { matched: true, slot_group: "fixed" }), item("FLEX", -4.25, 3, 3, { matched: true, slot_group: "flex" })])).toBe(
      "Your RBs (+1.5) give you an edge. Flex: you trail by 4.3.",
    );
  });

  it("handles equal counts, a one-sided empty slot, and SUPER_FLEX blocks", () => {
    expect(edgeExplanation([item("WR", 5, 3, 3)])).toBe("Your WRs (+5.0) give you an edge, and no position trails by more than a point.");
    // One-sided empty fixed slot stays a matched like-for-like comparison.
    expect(edgeExplanation([item("TE", 10, 1, 0, { matched: true, slot_group: "fixed" })])).toBe(
      "Your TE (+10.0) gives you an edge, and no position trails by more than a point.",
    );
    expect(edgeExplanation([item("QB", 0.2, 1, 1, { matched: true, slot_group: "fixed" }), item("FLEX", 0.4, 2, 2, { matched: true, slot_group: "flex", flex_mix: [{ position: "QB", my_count: 1, opponent_count: 0 }] })])).toBe(
      "Fixed positions are level. Flex is level.",
    );
    expect(edgeExplanation([item("FLEX", 6, 2, 2, { matched: true, slot_group: "flex" })])).toBe("Flex: you +6.0.");
  });
});

describe("matchupVerdict", () => {
  const odds = (probability: number) => ({
    available: true,
    probability,
    my_projected_total: 100,
    opponent_projected_total: 90,
    coverage: { my: 1, opponent: 1 },
  });

  it("pre-game uses the win probability", () => {
    expect(matchupVerdict(baseResponse({ win_probability: odds(0.64), game_state: "pregame" })).headline).toBe(
      "You're favored to win.",
    );
    expect(matchupVerdict(baseResponse({ win_probability: odds(0.3) })).tone).toBe("risk");
    expect(matchupVerdict(baseResponse({ win_probability: odds(0.52) })).headline).toBe("Too close to call.");
  });

  it("live says on track; final reads the real result", () => {
    expect(matchupVerdict(baseResponse({ win_probability: odds(0.8), game_state: "live" })).headline).toBe(
      "You're on track to win.",
    );
    const final = baseResponse({
      game_state: "final",
      win_probability: odds(0),
      real_comparison: {
        my_points: 90,
        opponent_points: 100,
        margin: -10,
        edge: "opponent",
        basis: "sleeper_actual_lineup",
        basis_label: "",
      },
    });
    expect(matchupVerdict(final)).toEqual({ headline: "You lost this week.", tone: "risk" });
  });

  it("is honest with no probability", () => {
    expect(matchupVerdict(baseResponse({ win_probability: { available: false, reason: "no_starters" } })).headline).toBe(
      "Not enough projections yet to call it.",
    );
  });
});

describe("lineupPlayerPoints", () => {
  it("projection before kickoff, real points after, bye noted", () => {
    expect(lineupPlayerPoints(real({}))).toEqual({ value: 9.5, kind: "proj", note: null });
    expect(lineupPlayerPoints(real({ game_started: true, actual_points: 3.2 }))).toEqual({
      value: 3.2,
      kind: "pts",
      note: null,
    });
    expect(
      lineupPlayerPoints(
        real({ projection: { status: "bye_week", point_estimate: null, low: null, high: null, confidence: null, opponent: null } }),
      ),
    ).toEqual({ value: null, kind: null, note: "bye" });
  });
});

describe("mean-calibrated team totals", () => {
  const withMean = (point: number, mean: number | undefined) =>
    ({
      game_started: false,
      actual_points: 0,
      projection: { status: "ok", point_estimate: point, mean_estimate: mean, low: 1, high: 20, confidence: "medium", opponent: "SEA" },
    }) as never;

  it("lineupPlayerPoints: point by default (start/sit), mean on request, falling back to point", () => {
    expect(lineupPlayerPoints(withMean(9.5, 10.2)).value).toBe(9.5);
    expect(lineupPlayerPoints(withMean(9.5, 10.2), "mean").value).toBe(10.2);
    expect(lineupPlayerPoints(withMean(9.5, undefined), "mean").value).toBe(9.5);
  });

  it("lineupTotals sums the mean-calibrated projections, like the server's win probability", () => {
    expect(
      lineupTotals([
        { slot: "QB", mine: withMean(10, 11), opponent: withMean(9, 9) },
        { slot: "WR", mine: withMean(8, 9), opponent: withMean(7, undefined) },
      ]),
    ).toEqual({ mine: 20, opponent: 16, margin: 4 });
  });
});

describe("lineupComparisonRows", () => {
  it("zips each slot group, keeps empty slots, and leaves unmatched cells null", () => {
    const mine = [
      real({ player_id: "q", slot: "QB" }),
      real({ player_id: "r1", slot: "RB" }),
      real({ player_id: "r2", slot: "RB" }),
      real({ player_id: "d", slot: "DEF" }),
    ];
    const theirs = [real({ player_id: "oq", slot: "QB" }), real({ player_id: "or1", slot: "RB" })];
    const rows = lineupComparisonRows(mine, theirs, [], ["RB"]);

    expect(rows.map((row) => row.slot)).toEqual(["QB", "RB", "RB", "DEF"]);
    expect(rows[1].opponent).not.toBe("empty");
    expect(rows[2].opponent).toBe("empty");
    expect(rows[3].opponent).toBeNull();
  });
});

describe("suggested moves (suggested vs actual diff)", () => {
  const move: MatchupSuggestedMove = {
    slot: "FLEX",
    start: {
      player_id: "x",
      name: "Chris Godwin Jr.",
      position: "WR",
      team: "TB",
      tier: null,
      slot: "FLEX",
      points: 6.3,
      projection_status: "ok",
      injury_label: "",
    },
    over: {
      player_id: "y",
      name: "Makai Leni",
      position: "WR",
      team: "JAX",
      tier: null,
      slot: "FLEX",
      points: 4.7,
      projection_status: "ok",
      injury_label: "",
    },
    over_reason: null,
    gain: 1.6,
    locked: false,
  };

  it("labels the over line by reason", () => {
    expect(moveOverLine(move)).toBe("Over Makai Leni (Proj 4.7)");
    expect(moveOverLine({ ...move, over_reason: "bye_week" })).toBe("Over Makai Leni (on bye)");
    expect(moveOverLine({ ...move, over_reason: "ruled_out", over: { ...move.over!, injury_label: "Out" } })).toBe(
      "Over Makai Leni (Out)",
    );
    expect(moveOverLine({ ...move, over: null, over_reason: "empty_slot" })).toBe("Fills your empty FLEX slot");
  });

  it("splits the over line around the benched player's name (the name is a tap target)", () => {
    expect(moveOverParts(move)).toEqual({ before: "Over ", name: "Makai Leni", after: " (Proj 4.7)" });
    expect(moveOverParts({ ...move, over: null, over_reason: "empty_slot" })).toEqual({ before: "Fills your empty FLEX slot", name: null, after: "" });
  });

  it("adds a slot ordinal only when the lineup has several of that slot", () => {
    const actual = [real({ player_id: "y", slot: "FLEX" })];
    expect(moveSlotLabel(move, actual)).toBe("FLEX");
    const rbMove = { ...move, slot: "RB", over: { ...move.over!, player_id: "r2" } };
    const rbs = [real({ player_id: "r1", slot: "RB" }), real({ player_id: "r2", slot: "RB" })];
    expect(moveSlotLabel(rbMove, rbs)).toBe("RB2");
  });
});

describe("lineup head-to-head helpers", () => {
  it("splits and picks winners, tolerating missing numbers", () => {
    expect(headToHeadShare(10, 30)).toBe(25);
    expect(headToHeadShare(null, 30)).toBeNull();
    expect(headToHeadShare(0, 0)).toBeNull();
    expect(rowWinner(12.04, 12.0)).toBe("tie");
    expect(rowWinner(15, 12)).toBe("mine");
    expect(rowWinner(null, 12)).toBeNull();
  });
  it("totals only players with a number", () => {
    const p = (pts: number) => ({ actual_points: pts, game_started: true }) as never;
    expect(
      lineupTotals([
        { slot: "QB", mine: p(20), opponent: p(15) },
        { slot: "RB", mine: "empty", opponent: null },
      ]),
    ).toEqual({ mine: 20, opponent: 15, margin: 5 });
  });
});

describe("matchup, trade hub and alerts not-ready copy shared with the app", () => {
  it("uses the shared sentences", async () => {
    const copy = await import("./notReadyCopy");
    const { matchupReasonMessage: m } = await import("./matchupPresentation");
    const { tradeHubReasonMessage } = await import("./tradeHubPresentation");
    const { alertsReasonMessage } = await import("./alertsPresentation");
    expect(m("not_a_member_of_league")).toBe(copy.MATCHUP_NOT_ON_TEAM);
    expect(m("no_sleeper_username_linked")).toBe(copy.MATCHUP_LINK_ACCOUNT);
    expect(tradeHubReasonMessage("no_sleeper_username_linked")).toBe(copy.TRADE_HUB_LINK_ACCOUNT);
    expect(tradeHubReasonMessage("empty_roster")).toBe(copy.TRADE_HUB_EMPTY_ROSTER);
    expect(alertsReasonMessage("no_sleeper_username_linked")).toBe(copy.ALERTS_LINK_ACCOUNT);
    expect(alertsReasonMessage("sleeper_user_not_found")).toBe(copy.ALERTS_USER_NOT_FOUND);
    expect(m("no_matchup_data")).toBe("Sleeper doesn't have matchups posted for this week yet.");
    expect(m("no_matchup_data", undefined, "ESPN")).toBe("ESPN doesn't have matchups posted for this week yet.");
    for (const v of Object.values(copy).filter((x) => typeof x === "string")) expect(v).not.toMatch(/web app|—|…/);
  });
});
