import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/** Minimal `expect` over node:assert so this file mirrors web-next/src/lib/computedSurface.test.ts case for case. */
function expect(actual: unknown) {
  return {
    toBe: (v: unknown) => assert.equal(actual, v),
    toEqual: (v: unknown) => assert.deepEqual(actual, v),
    toBeNull: () => assert.equal(actual, null),
    toHaveLength: (n: number) => assert.equal((actual as { length: number }).length, n),
    toMatch: (re: RegExp) => assert.match(String(actual), re),
    toMatchObject: (v: Record<string, unknown>) => {
      for (const [k, val] of Object.entries(v)) assert.deepEqual((actual as Record<string, unknown>)[k], val);
    },
  };
}

import {
  dropPointsPerWeek,
  edgeCountsLine,
  exposureTotalValue,
  faabBand,
  faabConfidenceHint,
  foreseeableShareLabel,
  imputedCaveat,
  lineupBasisLine,
  offerGainLines,
  partnersCheckedLabel,
  planPhaseChips,
  matchupChip,
  trendingAddsChip,
  waiverBoardChips,
  injuryGapNote,
  lineupRole,
  positionRankLabel,
  ppgLabel,
  quietReasonLine,
  rosterRoomChip,
  rosterValueRankLabel,
  roundupHero,
  shortSurname,
  splitChips,
  startShareLabel,
  usageWhy,
  waiverClearLabel,
  waiverContextChips,
  weatherNote,
} from './computedSurface.ts';

describe("waiver context chips", () => {
  it("builds handcuff, cover, need, clear-time and schedule chips in priority order", () => {
    const chips = waiverContextChips({ position: "RB", handcuff_of: "Bijan Robinson", injury_cover_for: "Colston Loveland", fills_need: true, acquisition: "on_waivers", acquisition_until: "2026-12-09T12:00:00Z", schedule_note: "Bye wk 9" });
    expect(chips.map((c) => c.label)).toEqual(["Handcuff: Robinson", "Covers: Loveland", "Fills RB need", "Waivers clear Wed", "Bye wk 9"]);
    expect(splitChips(chips).visible).toHaveLength(2);
    expect(splitChips(chips).hidden).toHaveLength(3);
  });

  it("hides every chip for null, empty or false fields", () => {
    expect(waiverContextChips({ handcuff_of: null, injury_cover_for: "", schedule_note: "  ", fills_need: false, acquisition: "on_waivers", acquisition_until: null })).toEqual([]);
    expect(waiverContextChips({})).toEqual([]);
  });

  it("never says a fact twice and only dates a player who is actually on waivers", () => {
    expect(waiverContextChips({ fills_need: true, position: "WR" }, ["Fills need"])).toEqual([]);
    expect(waiverContextChips({ acquisition: "free_agent_now", acquisition_until: "2026-12-09T12:00:00Z" })).toEqual([]);
    expect(waiverClearLabel("not a date")).toBeNull();
  });

  it("keeps a descriptive phrase whole and strips name suffixes", () => {
    expect(shortSurname("your injured starter")).toBe("your injured starter");
    expect(shortSurname("Marvin Harrison Jr.")).toBe("Harrison");
    expect(shortSurname(null)).toBe("");
  });
});

describe("roster room and drop cost", () => {
  it("names open spots, a full roster, and nothing when the limit is unknown", () => {
    expect(rosterRoomChip({ active_limit: 22, open_spots: 2, is_full: false })).toMatchObject({ label: "2 open spots", tone: "success" });
    expect(rosterRoomChip({ active_limit: 22, open_spots: 1, is_full: false })?.label).toBe("1 open spot");
    expect(rosterRoomChip({ active_limit: 22, open_spots: 0, is_full: true })).toMatchObject({ label: "Roster full", full: true });
    expect(rosterRoomChip({ active_limit: null, open_spots: null, is_full: false })).toBeNull();
    expect(rosterRoomChip(null)).toBeNull();
  });

  it("formats start share and per-week points, hiding missing or out-of-range values", () => {
    expect(startShareLabel(0.12)).toBe("Starts 12% of weeks");
    expect(startShareLabel(undefined)).toBeNull();
    expect(startShareLabel(1.4)).toBeNull();
    expect(dropPointsPerWeek({ lineup_points_per_week: -0.8 })).toBe(-0.8);
    expect(dropPointsPerWeek({})).toBeNull();
  });
});

describe("FAAB confidence", () => {
  const faab = { low_bid: 8, high_bid: 14, remaining: 100 };
  it("widens a low-confidence range and leaves other confidences alone", () => {
    expect(faabBand({ ...faab, data_confidence: "low" })).toEqual({ low: 6, high: 18, widened: true });
    expect(faabBand({ ...faab, data_confidence: "high" })).toEqual({ low: 8, high: 14, widened: false });
    expect(faabBand(faab)).toEqual({ low: 8, high: 14, widened: false });
  });
  it("never widens past what is left to spend", () => {
    expect(faabBand({ low_bid: 18, high_bid: 20, remaining: 21, data_confidence: "low" }).high).toBe(21);
  });
  it("only hints at low confidence", () => {
    expect(faabConfidenceHint({ data_confidence: "low" })).toMatch(/Low confidence/);
    expect(faabConfidenceHint({ data_confidence: "medium" })).toBeNull();
    expect(faabConfidenceHint(null)).toBeNull();
  });
});

describe("matchup honesty", () => {
  it("states the imputed-starters caveat, singular and plural, and nothing otherwise", () => {
    expect(imputedCaveat({ available: true, imputed_starters: { my: 1, opponent: 1 }, note: "n" })).toEqual({ label: "Win % assumes 2 projected starters", note: "n" });
    expect(imputedCaveat({ available: true, imputed_starters: { my: 1, opponent: 0 } })?.label).toBe("Win % assumes 1 projected starter");
    expect(imputedCaveat({ available: true, imputed_starters: { my: 0, opponent: 0 } })).toBeNull();
    expect(imputedCaveat({ available: true })).toBeNull();
    expect(imputedCaveat({ available: false, imputed_starters: { my: 2, opponent: 0 } })).toBeNull();
    expect(imputedCaveat(null)).toBeNull();
  });

  it("lists starters compared and unmodeled slots, or nothing without edges", () => {
    expect(edgeCountsLine([{ position: "RB", my_count: 2, opponent_count: 2, unmodeled: 0 }, { position: "WR", my_count: 3, opponent_count: 2, unmodeled: 2 }])).toBe("Starters compared: RB 2 v 2 · WR 3 v 2 · 2 starters have no projection and add nothing");
    expect(edgeCountsLine([])).toBeNull();
    expect(edgeCountsLine(undefined)).toBeNull();
  });

  it("notes positions folded into flex when starter counts differ", () => {
    const edges = [
      { position: "QB", my_count: 1, opponent_count: 1, unmodeled: 0, matched: true, slot_group: "fixed" },
      { position: "FLEX", my_count: 7, opponent_count: 7, unmodeled: 0, matched: true, slot_group: "flex", flex_mix: [{ position: "RB", my_count: 4, opponent_count: 2 }, { position: "WR", my_count: 3, opponent_count: 5 }] },
    ];
    expect(edgeCountsLine(edges)).toBe("Starters compared: QB 1 v 1 · FLEX 7 v 7 · Compared as flex: RB 4 v 2, WR 3 v 5");
    expect(edgeCountsLine([{ position: "RB", my_count: 4, opponent_count: 2, unmodeled: 0, matched: false }])).toBe("Starters compared: RB 4 v 2 · Compared as flex: RB 4 v 2");
  });

  it("says what lineups were ranked on, once when both match", () => {
    expect(lineupBasisLine({ lineup_basis_label: "weekly projections" }, { lineup_basis_label: "weekly projections" })).toBe("Lineups ranked on: weekly projections");
    expect(lineupBasisLine({ lineup_basis_label: "a" }, { lineup_basis_label: "b" })).toBe("Lineups ranked on: you a, opponent b");
    expect(lineupBasisLine({}, null)).toBeNull();
  });

  it("builds a weather note with the points it cost, only when applied", () => {
    expect(weatherNote({ applied: true, reason: "Heavy rain", points_before: 14.2 }, 12.1)).toEqual({ reason: "Heavy rain", delta: -2.1 });
    expect(weatherNote({ applied: true, reason: "Heavy rain" }, 12.1)).toEqual({ reason: "Heavy rain", delta: null });
    expect(weatherNote({ applied: false, reason: "Dome" }, 12)).toBeNull();
    expect(weatherNote({ reason: "" })).toBeNull();
    expect(weatherNote(null)).toBeNull();
  });
});

describe("trade finder", () => {
  it("labels partners checked", () => {
    expect(partnersCheckedLabel(11)).toBe("Checked 11 partners");
    expect(partnersCheckedLabel(1)).toBe("Checked 1 partner");
    expect(partnersCheckedLabel(0)).toBeNull();
    expect(partnersCheckedLabel(undefined)).toBeNull();
  });
  it("keeps the server's gain words, puts the only number on your side, and drops repeats", () => {
    expect(offerGainLines({ you_gain: "Fills RB2.", they_gain: "Covers WR.", lineup_points: 8, why: [] })).toEqual({ you: { text: "Fills RB2.", points: 8 }, they: { text: "Covers WR." } });
    expect(offerGainLines({ you_gain: "Fills RB2.", they_gain: "", lineup_points: null, why: ["Fills RB2."] })).toEqual({ you: null, they: null });
    expect(offerGainLines({ you_gain: "", lineup_points: 3 }).you).toEqual({ text: null, points: 3 });
  });
});

describe("GM plan, portfolio, roundup", () => {
  it("shows the phase chip, and the stance only when no stance tile is drawn", () => {
    expect(planPhaseChips({ phaseLabel: "Offseason", stanceLabel: "Retool", stanceTileShown: true }).map((c) => c.label)).toEqual(["Offseason"]);
    expect(planPhaseChips({ phaseLabel: "Offseason", stanceLabel: "Retool", stanceTileShown: false }).map((c) => c.label)).toEqual(["Offseason", "Stance: Retool"]);
    expect(planPhaseChips({ phaseLabel: "", stanceLabel: undefined, stanceTileShown: false })).toEqual([]);
  });
  it("says the quiet reason only when quiet and given", () => {
    expect(quietReasonLine("Nothing today.", true)).toBe("Nothing today.");
    expect(quietReasonLine("Nothing today.", false)).toBeNull();
    expect(quietReasonLine("  ", true)).toBeNull();
    // An older server sent its reason code here: never drawn as a sentence.
    expect(quietReasonLine("empty_roster", true)).toBeNull();
    expect(quietReasonLine("no_sleeper_username_linked", true)).toBeNull();
  });
  it("formats the roster-value rank and total value", () => {
    expect(rosterValueRankLabel(3, false)).toBe("Roster value #3");
    expect(rosterValueRankLabel(3, true)).toBe("Roster value T3");
    expect(rosterValueRankLabel(null)).toBeNull();
    expect(exposureTotalValue(48200)).toBe("48,200");
    expect(exposureTotalValue(0)).toBeNull();
  });
  it("builds the roundup hero only when points were left and the share is valid", () => {
    expect(roundupHero({ foreseeable_share: 0.62, total_left_on_bench: 49.8, avg_left_on_bench: 8.3, weeks_reviewed: 6 })).toEqual({ share: "62%", avgLostPerWeek: -8.3, caption: "6 weeks · 49.8 pts left on the bench" });
    expect(roundupHero({ foreseeable_share: 0.5, total_left_on_bench: 0, avg_left_on_bench: 0, weeks_reviewed: 3 })).toBeNull();
    expect(roundupHero({ foreseeable_share: undefined, total_left_on_bench: 10 })).toBeNull();
    expect(foreseeableShareLabel(1.2)).toBeNull();
  });
});

describe("usage why", () => {
  const metrics = [{ key: "snap_share", label: "Snap share", unit: "pct", last4: 0.78, season: 0.66, games_with_data: 8, season_total: 214, last4_total: 120, percentile_note: "Small sample" }];
  it("explains each flag from the metrics it names, with the sample size", () => {
    const why = usageWhy({ metrics, flags: [{ key: "role_expanding", evidence_metrics: ["snap_share"] }], games_played: 8 });
    expect(why).toHaveLength(1);
    expect(why[0].rows[0].text).toBe("Last 4 78% vs season 66% · 8 games of data · season total 214, last 4 120 · Small sample");
    expect(why[0].sample).toBe("Based on 8 games");
  });
  it("returns nothing when the evidence names no known metric or there is no flag", () => {
    expect(usageWhy({ metrics, flags: [{ key: "x", evidence_metrics: ["routes"] }] })).toEqual([]);
    expect(usageWhy({ metrics, flags: [] })).toEqual([]);
    expect(usageWhy(null)).toEqual([]);
  });
});

describe("polish batch chips", () => {
  it("builds the matchup chip with home or away and the defense tier", () => {
    expect(matchupChip("CIN", "weak", true)).toEqual({ key: "matchup", label: "vs CIN \u00B7 soft D", tone: "success" });
    expect(matchupChip("DAL", "tough", false)?.label).toBe("@ DAL \u00B7 tough D");
    expect(matchupChip("DAL", null, null)?.label).toBe("vs DAL");
    expect(matchupChip(null, "weak", true)).toBeNull();
  });
  it("shows trending adds and the injury gap only when the data exists", () => {
    expect(trendingAddsChip(1240)?.label).toBe("\u2191 1,240 adds");
    expect(trendingAddsChip(0)).toBeNull();
    expect(trendingAddsChip(null)).toBeNull();
    const none = waiverBoardChips({ sleeper_trending_add_count: null, injury_replacement_note: "", evidence: { opponent: null } });
    expect(none).toEqual([]);
    const all = waiverBoardChips({ sleeper_trending_add_count: 50, opponent_is_home: true, injury_replacement_note: "Covers an injured RB1", evidence: { opponent: "CIN", opponent_defense_tier: "weak" } });
    expect(all.map((c) => c.key)).toEqual(["trending", "matchup", "injury_gap"]);
    expect(injuryGapNote({ injury_replacement_note: " Covers an injured RB1 " })).toBe("Covers an injured RB1");
  });
  it("labels a position rank plainly (no grade) and never invents one", () => {
    expect(positionRankLabel("WR", 45)).toBe("WR45");
    expect(positionRankLabel("te", 3.4)).toBe("TE3");
    expect(positionRankLabel("WR", null)).toBeNull();
    expect(positionRankLabel(null, 3)).toBeNull();
    expect(positionRankLabel("WR", 0)).toBeNull();
  });
  it("derives the lineup role from the suggested lineup: starter, flex, depth, and none for IR/taxi or no data", () => {
    expect(lineupRole({ slot: "WR", suggested_starter: true, roster_slot: "starter" })).toMatchObject({ label: "Starter", tone: "success" });
    expect(lineupRole({ slot: "FLEX", suggested_starter: true })).toMatchObject({ label: "Flex", tone: "accent" });
    expect(lineupRole({ slot: "SUPER_FLEX", suggested_starter: true })?.label).toBe("Flex");
    expect(lineupRole({ slot: "BENCH", suggested_starter: false })).toMatchObject({ label: "Depth", tone: "muted" });
    expect(lineupRole({ slot: null, suggested_starter: false, roster_slot: "ir" })).toBeNull();
    expect(lineupRole({ slot: null, suggested_starter: false, roster_slot: "taxi" })).toBeNull();
    expect(lineupRole({ slot: null })).toBeNull();
    expect(lineupRole(null)).toBeNull();
  });
  it("formats season ppg and omits a missing or zero average", () => {
    expect(ppgLabel(10.44)).toBe("10.4 ppg");
    expect(ppgLabel(0)).toBeNull();
    expect(ppgLabel(null)).toBeNull();
  });
});
