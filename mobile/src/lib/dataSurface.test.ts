import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/** Minimal `expect` over node:assert so this file mirrors web-next/src/lib/dataSurface.test.ts case for case. */
function expect(actual: unknown) {
  return {
    toBe: (v: unknown) => assert.equal(actual, v),
    toEqual: (v: unknown) => assert.deepEqual(actual, v),
    toBeNull: () => assert.equal(actual, null),
    toHaveLength: (n: number) => assert.equal((actual as { length: number }).length, n),
    toContain: (v: string) => assert.ok(String(actual).includes(v)),
    toMatch: (re: RegExp) => assert.match(String(actual), re),
    toMatchObject: (v: Record<string, unknown>) => {
      for (const [k, val] of Object.entries(v)) assert.deepEqual((actual as Record<string, unknown>)[k], val);
    },
  };
}

import {
  adpDraftsLabel,
  adpSignals,
  adpRiserDelta,
  adpVerdictChip,
  canonicalRankLabel,
  hasPickBreakdown,
  injuryHealthyNote,
  injuryLineFor,
  injuryTimingLabel,
  injuryValueCost,
  lineupSigmaLabel,
  lineupSurface,
  mySlotLabel,
  needsHeadlineChip,
  needsRoom,
  pickBuckets,
  pickConfidenceLabel,
  pickFactors,
  pickFormulaLine,
  pickSlotLabel,
  slotRankText,
  teamValueLine,
} from './dataSurface.ts';

const line = { player_id: "p1", estimated_weeks_out: 6, estimated_weeks_low: 4, estimated_weeks_high: 8, season_ending: false, listed_value: 1100, healthy_value: 1450, availability_cost: 350 };

describe("injury timing", () => {
  it("labels a range, a single estimate and a season-ender", () => {
    expect(injuryTimingLabel(line)).toBe("OUT ~4-8 wk");
    expect(injuryTimingLabel({ ...line, estimated_weeks_low: null, estimated_weeks_high: null })).toBe("OUT ~6 wk");
    expect(injuryTimingLabel({ ...line, season_ending: true })).toBe("OUT for season");
  });
  it("hides with no timing or no line", () => {
    expect(injuryTimingLabel(null)).toBeNull();
    expect(injuryTimingLabel({ player_id: "x" })).toBeNull();
  });
  it("prices the cost as a negative Delta value and only when something was priced", () => {
    expect(injuryValueCost(line)).toBe(-350);
    expect(injuryValueCost({ ...line, availability_cost: 0 })).toBeNull();
    expect(injuryValueCost({ player_id: "x" })).toBeNull();
  });
  it("notes listed vs healthy only when both exist and differ", () => {
    expect(injuryHealthyNote(line)).toBe("Priced at 1,100 after injury, 1,450 if healthy");
    expect(injuryHealthyNote({ ...line, healthy_value: 1100 })).toBeNull();
    expect(injuryHealthyNote({ player_id: "x" })).toBeNull();
  });
  it("finds the line for a player id", () => {
    expect(injuryLineFor([line], "p1")).toBe(line);
    expect(injuryLineFor([line], "p2")).toBeNull();
    expect(injuryLineFor(undefined, "p1")).toBeNull();
    expect(injuryLineFor([line], null)).toBeNull();
  });
});

describe("lineup model surface", () => {
  const model = {
    points: { per_week_delta: -1.2 },
    worst_position: "TE",
    pickup: { name: "Free Agent", position: "TE", expected_ppg: 7.1, points_recovered_ros: 3.14 },
    uncertainty: { sigma_points: 5.2 },
    win_now_delta: 120,
    future_delta: -80,
  };
  it("shows every piece when present", () => {
    const s = lineupSurface(model)!;
    expect(s.sigma).toBe("±5");
    expect(s.perWeek).toBe(-1.2);
    expect(s.worst?.label).toBe("Weakest spot after: TE");
    expect(s.pickup).toEqual({ text: "Waiver pickup Free Agent recovers", recovers: 3.1 });
    expect(s.split).toEqual({ now: 120, future: -80 });
  });
  it("hides each piece that is null and everything when nothing is there", () => {
    const s = lineupSurface({ points: {}, worst_position: null, pickup: null, uncertainty: null, win_now_delta: 0, future_delta: 0 });
    expect(s).toBeNull();
    const partial = lineupSurface({ worst_position: "RB" })!;
    expect(partial.worst?.label).toBe("Weakest spot after: RB");
    expect(partial.pickup).toBeNull();
    expect(partial.split).toBeNull();
    expect(partial.sigma).toBeNull();
  });
  it("drops a pickup that recovers under half a point", () => {
    expect(lineupSurface({ pickup: { name: "X", points_recovered_ros: 0.3 } })).toBeNull();
  });
  it("formats sigma by size and hides zero", () => {
    expect(lineupSigmaLabel({ uncertainty: { sigma_points: 0.6 } })).toBe("±0.6");
    expect(lineupSigmaLabel({ uncertainty: { sigma_points: 0 } })).toBeNull();
    expect(lineupSigmaLabel(null)).toBeNull();
  });
});

describe("pick valuation", () => {
  const pick = { score: 1240, base_score: 1500, future_discount: 0.83, class_strength_multiplier: 1.05, format_multiplier: 1, team_modifier: 1, early_probability: 0.5, mid_probability: 0.3, late_probability: 0.2, projected_slot_percentile: 0.72, projection_confidence: 0.62 };
  it("builds the three buckets in board order", () => {
    expect(pickBuckets(pick).map((b) => [b.key, b.pct])).toEqual([["early", 50], ["mid", 30], ["late", 20]]);
    expect(pickBuckets({})).toEqual([]);
    expect(pickBuckets({ early_probability: 1.4 })).toEqual([]);
  });
  it("lists only multipliers that move the value", () => {
    expect(pickFactors(pick).map((f) => f.key)).toEqual(["future", "class"]);
  });
  it("writes the value formula", () => {
    expect(pickFormulaLine(pick)).toBe("Value 1,240 = base 1,500 × 0.83 future discount × 1.05 class strength");
    expect(pickFormulaLine({ score: 5 })).toBeNull();
  });
  it("labels slot percentile and confidence", () => {
    expect(pickSlotLabel(pick)).toContain("Slot percentile 72");
    expect(pickSlotLabel({})).toBeNull();
    expect(pickConfidenceLabel(pick)).toBe("High confidence · 62%");
    expect(pickConfidenceLabel({ projection_confidence: 0.3 })).toBe("Low confidence · 30%");
    expect(pickConfidenceLabel({})).toBeNull();
  });
  it("has a breakdown only when something is there", () => {
    expect(hasPickBreakdown(pick)).toBe(true);
    expect(hasPickBreakdown({ score: 10 })).toBe(false);
    expect(hasPickBreakdown(null)).toBe(false);
  });
});

describe("needs model", () => {
  const model = {
    weakest_position: "WR",
    no_need: false,
    positions: [
      {
        position: "WR",
        weakest_slot: { slot: "WR2", rank: 9, of: 12, pct: 0.73 },
        slot_ranks: [{ slot: "WR1", rank: 3, of: 12, pct: 0.18 }, { slot: "WR2", rank: 9, of: 12, pct: 0.73 }],
        depth_short: 1,
        aging_starters: ["Old Guy", "Older Guy"],
        future_gap: true,
      },
      { position: "TE", weakest_slot: null, slot_ranks: [], depth_short: 0, aging_starters: [], future_gap: false },
    ],
  };
  it("ranks a slot against the league", () => {
    expect(slotRankText({ slot: "WR2", rank: 9, of: 12 })).toBe("WR2 ranks 9th of 12");
    expect(slotRankText({ slot: "WR2", rank: 9, of: 1 })).toBeNull();
    expect(slotRankText(null)).toBeNull();
  });
  it("builds a room's chips and slot line", () => {
    const room = needsRoom(model, "WR")!;
    expect(room.chips.map((c) => c.label)).toEqual(["WR2 ranks 9th of 12", "Short 1 deep", "2 aging starters", "Future gap"]);
    expect(room.chips[0].tone).toBe("warning");
    expect(room.slotLine).toBe("WR1 ranks 3rd of 12 · WR2 ranks 9th of 12");
  });
  it("hides a room with nothing to say and an unknown room", () => {
    expect(needsRoom(model, "TE")).toBeNull();
    expect(needsRoom(model, "QB")).toBeNull();
    expect(needsRoom(null, "WR")).toBeNull();
  });
  it("headlines no_need in green, else the weakest position, else nothing", () => {
    expect(needsHeadlineChip({ no_need: true })).toEqual({ label: "No glaring needs", tone: "success" });
    expect(needsHeadlineChip(model)).toEqual({ label: "Weakest: WR", tone: "warning" });
    expect(needsHeadlineChip({ no_need: false, weakest_position: null })).toBeNull();
    expect(needsHeadlineChip(null)).toBeNull();
  });
});

describe("live draft", () => {
  it("turns a falling ADP number into a riser", () => {
    expect(adpRiserDelta(-3.2)).toBe(3.2);
    expect(adpRiserDelta(2.4)).toBe(-2.4);
    expect(adpRiserDelta(0.4)).toBeNull();
    expect(adpRiserDelta(null)).toBeNull();
  });
  it("chips value and reach, leaves aligned and missing blank", () => {
    expect(adpVerdictChip("value")?.tone).toBe("success");
    expect(adpVerdictChip("reach")?.tone).toBe("warning");
    expect(adpVerdictChip("aligned")).toBeNull();
    expect(adpVerdictChip(null)).toBeNull();
  });
  it("labels drafts, canonical rank, slot and team value", () => {
    expect(adpDraftsLabel(40)).toBe("40 drafts");
    expect(adpDraftsLabel(1)).toBe("1 draft");
    expect(adpDraftsLabel(null)).toBeNull();
    expect(canonicalRankLabel({ canonical_overall_rank: 12, canonical_position_rank: 5, position: "WR" })).toBe("Consensus #12 · WR5");
    expect(canonicalRankLabel({ canonical_overall_rank: 12 })).toBe("Consensus #12");
    expect(canonicalRankLabel({ canonical_overall_rank: null })).toBeNull();
    expect(mySlotLabel(4)).toBe("You pick 4th");
    expect(mySlotLabel(0)).toBeNull();
    expect(teamValueLine({ starter_value: 7420, total_value: 9850 })).toBe("Starters 7,420 · Total 9,850");
    expect(teamValueLine({ starter_value: 7420 })).toBeNull();
  });
});

describe("adpSignals", () => {
  it("collects the face chips and the expansion facts", () => {
    const s = adpSignals({ adp_verdict: "value", adp_trend: -3.2, adp_drafts: 40, adp_est_sf_delta: -2.5, canonical_overall_rank: 12, canonical_position_rank: 5, position: "WR" })!;
    expect(s.verdict?.label).toBe("Value");
    expect(s.riser).toBe(3.2);
    expect(s.drafts).toBe("40 drafts");
    expect(s.canonical).toBe("Consensus #12 · WR5");
    expect(s.estSfDelta).toBe(-2.5);
  });
  it("is null when the row carries none of it", () => {
    expect(adpSignals({ adp_verdict: "aligned", adp_trend: 0.2, adp_drafts: null })).toBeNull();
    expect(adpSignals(null)).toBeNull();
  });
});
