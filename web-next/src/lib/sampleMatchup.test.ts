import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { formatMoneyRange } from "./money";
import { lineupComparisonRows, lineupTotals } from "./matchupPresentation";
import { sampleMatchupResponse, sampleWaiversResponse } from "./sampleMatchup";
import { sampleDay, sampleTodayModel } from "./sampleDashboard";
import {
  SAMPLE_BENCH_MOVER,
  SAMPLE_GAME_PLAN,
  SAMPLE_MATCHUP,
  SAMPLE_MY_LINEUP,
  SAMPLE_OPPONENT_LINEUP,
  SAMPLE_ROSTER,
  SAMPLE_TABS,
  SAMPLE_TODAY,
  SAMPLE_TRADE,
  SAMPLE_WAIVER_ADDS,
  sampleLineupTotal,
  sampleSuggestedLineup,
  sampleSwapGain,
  sampleTabFrom,
} from "./sampleLeague";

const round1 = (n: number) => Math.round(n * 10) / 10;

describe("sample Matchup numbers add up", () => {
  const matchup = sampleMatchupResponse();
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;

  it("each team total is the sum of the starters shown (points once his game is on, else the projection)", () => {
    const rows = lineupComparisonRows(mine.real_starters, opponent.real_starters);
    const totals = lineupTotals(rows);
    expect(round1(totals.mine)).toBe(SAMPLE_MATCHUP.myTotal);
    expect(round1(totals.opponent)).toBe(SAMPLE_MATCHUP.opponentTotal);
    expect(SAMPLE_MATCHUP.myTotal).toBe(round1(SAMPLE_MY_LINEUP.reduce((s, p) => s + (p.points ?? p.projection), 0)));
    expect(matchup.win_probability?.my_projected_total).toBe(SAMPLE_MATCHUP.myTotal);
    expect(matchup.win_probability?.opponent_projected_total).toBe(SAMPLE_MATCHUP.opponentTotal);
  });

  it("the live scores are the sum of the points of the games that are on", () => {
    expect(mine.real_points).toBe(round1(mine.real_starters.reduce((s, p) => s + (p.game_started ? (p.actual_points ?? 0) : 0), 0)));
    expect(opponent.real_points).toBe(round1(opponent.real_starters.reduce((s, p) => s + (p.game_started ? (p.actual_points ?? 0) : 0), 0)));
    expect(mine.real_points).toBe(57.7);
    expect(opponent.real_points).toBe(49);
  });

  it("the suggested swap equals the difference between the two players, and the suggested lineup is that much higher", () => {
    const move = matchup.suggested_moves![0];
    const sit = SAMPLE_MY_LINEUP.find((p) => p.id === move.over!.player_id)!;
    expect(move.start.player_id).toBe(SAMPLE_BENCH_MOVER.id);
    expect(move.start.points).toBe(SAMPLE_BENCH_MOVER.projection);
    expect(move.over!.points).toBe(sit.projection);
    expect(move.gain).toBe(round1(SAMPLE_BENCH_MOVER.projection - sit.projection));
    expect(move.gain).toBe(sampleSwapGain());
    expect(move.locked).toBe(false);
    expect(sampleLineupTotal(sampleSuggestedLineup())).toBe(round1(SAMPLE_MATCHUP.myTotal + sampleSwapGain()));
    const suggested = lineupTotals(lineupComparisonRows(mine.starters, opponent.starters));
    expect(round1(suggested.mine)).toBe(round1(SAMPLE_MATCHUP.myTotal + sampleSwapGain()));
  });

  it("the starters are sample roster players, the swap players are not both starting, the opponent is made up", () => {
    const rosterIds = new Set(SAMPLE_ROSTER.map((p) => p.id));
    expect(SAMPLE_MY_LINEUP.every((p) => rosterIds.has(p.id))).toBe(true);
    expect(SAMPLE_MY_LINEUP.some((p) => p.id === SAMPLE_BENCH_MOVER.id)).toBe(false);
    expect(SAMPLE_OPPONENT_LINEUP.some((p) => rosterIds.has(p.id))).toBe(false);
    const rosterNames = new Set(SAMPLE_ROSTER.map((p) => p.name));
    expect(SAMPLE_OPPONENT_LINEUP.some((p) => rosterNames.has(p.name))).toBe(false);
    for (const p of SAMPLE_MY_LINEUP) expect(SAMPLE_ROSTER.find((r) => r.id === p.id)?.name).toBe(p.name);
  });

  it("agrees with the Today view: opponent, win chance, totals, the swap and the lineup rows", () => {
    const { line, move } = sampleTodayModel(1_800_000_000_000);
    expect(line.opponentName).toBe(opponent.team_name);
    expect(line.winPercent).toBe(Math.round((matchup.win_probability?.probability ?? 0) * 100));
    expect(SAMPLE_TODAY.myProjected).toBe(SAMPLE_MATCHUP.myTotal);
    expect(SAMPLE_TODAY.opponentProjected).toBe(SAMPLE_MATCHUP.opponentTotal);
    expect(line.live?.mine).toBe(mine.real_points);
    expect(line.live?.opponent).toBe(opponent.real_points);
    expect(move.swap.gain).toBe(matchup.suggested_moves![0].gain);
    expect(move.swap.out?.id).toBe(matchup.suggested_moves![0].over!.player_id);
    expect(move.swap.replacement?.id).toBe(matchup.suggested_moves![0].start.player_id);
    const rows = sampleDay().lineup;
    expect(rows).toHaveLength(SAMPLE_MY_LINEUP.length);
    const shown = rows.reduce((s, r) => s + Number(r.value), 0);
    expect(round1(shown)).toBe(SAMPLE_MATCHUP.myTotal);
    expect(rows.find((r) => r.name.startsWith("M."))?.injury).toBe("Questionable");
  });
});

describe("sample Waivers agree with the roster", () => {
  const data = sampleWaiversResponse();
  const rosterIds = new Set(SAMPLE_ROSTER.map((p) => p.id));
  const rosterNames = new Set(SAMPLE_ROSTER.map((p) => p.name));

  it("every drop is on the sample roster and no free agent is", () => {
    expect(data.priority_adds.length).toBeGreaterThanOrEqual(3);
    for (const add of data.priority_adds) {
      const drop = add.drop_suggestion!.drop!;
      expect(rosterIds.has(drop.player_id)).toBe(true);
      expect(rosterNames.has(drop.name)).toBe(true);
      expect(rosterIds.has(add.player_id)).toBe(false);
      expect(rosterNames.has(add.name ?? "")).toBe(false);
    }
    for (const player of data.players) expect(rosterIds.has(player.player_id) || rosterNames.has(player.name ?? "")).toBe(false);
    for (const player of data.droppable_players!.players) expect(rosterIds.has(player.player_id)).toBe(true);
    for (const add of SAMPLE_WAIVER_ADDS) {
      expect(rosterIds.has(add.dropId)).toBe(true);
      if (add.coversId) expect(rosterIds.has(add.coversId)).toBe(true);
    }
  });

  it("does not contradict the other views: same add and cut as Today, the cut is not in the sample trade, the add is the handcuff Top moves names", () => {
    const first = data.priority_adds[0];
    expect(first.name).toBe(SAMPLE_TODAY.waiver.add.name);
    expect(first.player_id).toBe(SAMPLE_TODAY.waiver.add.id);
    expect(first.position).toBe(SAMPLE_TODAY.waiver.add.position);
    expect(first.drop_suggestion!.drop!.player_id).toBe(SAMPLE_TODAY.waiver.dropId);
    expect(SAMPLE_TODAY.waiver.bid).toBe(`Bid ${formatMoneyRange(first.faab!.low_bid, first.faab!.high_bid)}`);
    const traded = new Set([...SAMPLE_TRADE.give, ...SAMPLE_TRADE.get].map((p) => p.id));
    for (const add of data.priority_adds) expect(traded.has(add.drop_suggestion!.drop!.player_id)).toBe(false);
    const handcuff = SAMPLE_GAME_PLAN.find((m) => m.category === "waiver_opportunity")!;
    expect(first.handcuff_of).toBe(SAMPLE_ROSTER.find((p) => p.id === handcuff.playerId)!.name);
    // The Today bye is the TE: a tight end is on the wire to cover him.
    const bye = SAMPLE_ROSTER.find((p) => p.id === SAMPLE_TODAY.bye.playerId)!;
    expect(data.priority_adds.some((a) => a.position === bye.position)).toBe(true);
    expect(data.needed_positions).toEqual(["RB"]);
  });

  it("the roster is full, so every add comes with a cut, and a bid fits the FAAB left", () => {
    expect(data.roster_state!.active_count).toBe(SAMPLE_ROSTER.length);
    expect(data.roster_state!.is_full).toBe(true);
    for (const add of data.priority_adds) {
      expect(add.drop_suggestion!.drop_required).toBe(true);
      expect(add.faab!.low_bid).toBeLessThanOrEqual(add.faab!.high_bid);
      expect(add.faab!.high_bid).toBeLessThanOrEqual(data.faab_remaining!);
    }
  });
});

describe("sample tabs", () => {
  it("lists six tabs, the real Team page order, with every old value still there", () => {
    expect(SAMPLE_TABS.map((t) => t.label)).toEqual(["Today", "Roster", "Waivers", "Matchup", "Top moves", "Trade"]);
    for (const old of ["dashboard", "roster", "game_plan", "trade"]) expect(sampleTabFrom(old)).toBe(old);
    expect(sampleTabFrom("matchup")).toBe("matchup");
    expect(sampleTabFrom("waivers")).toBe("waivers");
  });

  it("an unknown or missing saved tab opens Today", () => {
    expect(sampleTabFrom("nope")).toBe("dashboard");
    expect(sampleTabFrom(undefined)).toBe("dashboard");
    expect(sampleTabFrom(null)).toBe("dashboard");
  });
});

describe("sample text rules", () => {
  it("has no em dash and no emoji in the payloads", () => {
    const text = JSON.stringify([sampleMatchupResponse(), sampleWaiversResponse(), SAMPLE_WAIVER_ADDS, SAMPLE_MY_LINEUP, SAMPLE_OPPONENT_LINEUP]);
    expect(text).not.toMatch(/—/);
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("stays identical to the mobile copy", () => {
    const web = readFileSync(resolve(__dirname, "sampleMatchup.ts"), "utf8");
    const mobile = readFileSync(resolve(__dirname, "../../../mobile/src/lib/sampleMatchup.ts"), "utf8");
    expect(mobile).toBe(web);
  });
});
