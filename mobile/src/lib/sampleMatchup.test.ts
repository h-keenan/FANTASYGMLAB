import assert from 'node:assert/strict';
import test from 'node:test';

import { lineupComparisonRows, lineupTotals } from './matchupPresentation.ts';
import { sampleMatchupResponse, sampleWaiversResponse } from './sampleMatchup.ts';
import { sampleDay, sampleTodayModel } from './sampleDashboard.ts';
import {
  SAMPLE_BENCH_MOVER,
  SAMPLE_MATCHUP,
  SAMPLE_MY_LINEUP,
  SAMPLE_ROSTER,
  SAMPLE_TABS,
  SAMPLE_TODAY,
  SAMPLE_TRADE,
  SAMPLE_WAIVER_ADDS,
  sampleSuggestedLineup,
  sampleLineupTotal,
  sampleSwapGain,
  sampleTabFrom,
} from './sampleLeague.ts';

const round1 = (n: number) => Math.round(n * 10) / 10;

test('sample Matchup: team totals are the sum of the starters shown', () => {
  const m = sampleMatchupResponse();
  const totals = lineupTotals(lineupComparisonRows(m.my_team!.real_starters, m.opponent!.real_starters));
  assert.equal(round1(totals.mine), SAMPLE_MATCHUP.myTotal);
  assert.equal(round1(totals.opponent), SAMPLE_MATCHUP.opponentTotal);
  assert.equal(m.win_probability?.my_projected_total, SAMPLE_MATCHUP.myTotal);
  assert.equal(m.my_team!.real_points, 57.7);
  assert.equal(m.opponent!.real_points, 49);
});

test('sample Matchup: the swap equals the difference between the two players', () => {
  const m = sampleMatchupResponse();
  const move = m.suggested_moves![0];
  assert.equal(move.gain, round1((move.start.points as number) - (move.over!.points as number)));
  assert.equal(move.gain, sampleSwapGain());
  assert.equal(move.start.player_id, SAMPLE_BENCH_MOVER.id);
  assert.equal(sampleLineupTotal(sampleSuggestedLineup()), round1(SAMPLE_MATCHUP.myTotal + sampleSwapGain()));
  const suggested = lineupTotals(lineupComparisonRows(m.my_team!.starters, m.opponent!.starters));
  assert.equal(round1(suggested.mine), round1(SAMPLE_MATCHUP.myTotal + sampleSwapGain()));
});

test('sample Matchup agrees with Today: win chance, totals, swap, lineup rows', () => {
  const m = sampleMatchupResponse();
  const { line, move } = sampleTodayModel(1_800_000_000_000);
  assert.equal(line.opponentName, m.opponent!.team_name);
  assert.equal(line.winPercent, Math.round((m.win_probability?.probability ?? 0) * 100));
  assert.equal(SAMPLE_TODAY.myProjected, SAMPLE_MATCHUP.myTotal);
  assert.equal(move.swap.gain, m.suggested_moves![0].gain);
  const rows = sampleDay().lineup;
  assert.equal(round1(rows.reduce((s, r) => s + Number(r.value), 0)), SAMPLE_MATCHUP.myTotal);
  assert.equal(SAMPLE_MY_LINEUP.length, rows.length);
});

test('sample Waivers: every drop is on the roster, no free agent is, and Today agrees', () => {
  const data = sampleWaiversResponse();
  const ids = new Set(SAMPLE_ROSTER.map((p) => p.id));
  const names = new Set(SAMPLE_ROSTER.map((p) => p.name));
  assert.ok(data.priority_adds.length >= 3);
  for (const add of data.priority_adds) {
    assert.ok(ids.has(add.drop_suggestion!.drop!.player_id));
    assert.ok(!ids.has(add.player_id) && !names.has(add.name ?? ''));
  }
  for (const p of data.players) assert.ok(!ids.has(p.player_id) && !names.has(p.name ?? ''));
  for (const a of SAMPLE_WAIVER_ADDS) assert.ok(ids.has(a.dropId));
  const first = data.priority_adds[0];
  assert.equal(first.name, SAMPLE_TODAY.waiver.add.name);
  assert.equal(first.drop_suggestion!.drop!.player_id, SAMPLE_TODAY.waiver.dropId);
  const traded = new Set([...SAMPLE_TRADE.give, ...SAMPLE_TRADE.get].map((p) => p.id));
  for (const add of data.priority_adds) assert.ok(!traded.has(add.drop_suggestion!.drop!.player_id));
});

test('sample tabs: six in the real Team order, old values still open', () => {
  assert.deepEqual(SAMPLE_TABS.map((t) => t.label), ['Today', 'Roster', 'Waivers', 'Matchup', 'Top moves', 'Trade']);
  for (const old of ['dashboard', 'roster', 'game_plan', 'trade']) assert.equal(sampleTabFrom(old), old);
  assert.equal(sampleTabFrom('matchup'), 'matchup');
  assert.equal(sampleTabFrom('nope'), 'dashboard');
  assert.equal(sampleTabFrom(undefined), 'dashboard');
});

test('sample payloads have no em dash and no emoji', () => {
  const text = JSON.stringify([sampleMatchupResponse(), sampleWaiversResponse(), SAMPLE_WAIVER_ADDS]);
  assert.doesNotMatch(text, /—/);
  assert.doesNotMatch(text, /\p{Extended_Pictographic}/u);
});
