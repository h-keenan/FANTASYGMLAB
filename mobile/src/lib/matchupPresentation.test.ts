import test from 'node:test';
import assert from 'node:assert/strict';

import {
  matchupActionLabel,
  matchupNextAction,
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
} from './matchupPresentation.ts';

const edge = (position: string, value: number, count = 2) => ({
  position,
  my_points: 0,
  opponent_points: 0,
  edge: value,
  my_count: count,
  opponent_count: count,
  unmodeled: 0,
});

test('formatSigned', () => {
  assert.equal(formatSigned(12.44), '+12.4');
  assert.equal(formatSigned(-8.2), '-8.2');
  assert.equal(formatSigned(0.01), '0.0');
});

test('edgeExplanation is built from the real position edges', () => {
  const text = edgeExplanation([edge('WR', 12.4), edge('TE', 4.8, 1), edge('RB', -8.2), edge('QB', -2.1, 1)]);
  assert.match(text ?? '', /WRs \(\+12\.4\)/);
  assert.match(text ?? '', /RBs \(-8\.2\)/);
  assert.equal(edgeExplanation([]), null);
});

const slotEdge = (position: string, value: number, mine: number, theirs: number, extra: Record<string, unknown> = {}) => ({
  position,
  my_points: 0,
  opponent_points: 0,
  edge: value,
  my_count: mine,
  opponent_count: theirs,
  unmodeled: 0,
  ...extra,
});

test('edgeExplanation never calls a position a problem when starter counts differ (RB 4 v 2, WR 3 v 5)', () => {
  const fromServer = [
    slotEdge('QB', 2.1, 1, 1, { matched: true, slot_group: 'fixed' }),
    slotEdge('TE', 0.2, 1, 1, { matched: true, slot_group: 'fixed' }),
    slotEdge('FLEX', 8.6, 7, 7, { matched: true, slot_group: 'flex' }),
  ];
  const text = edgeExplanation(fromServer as never) ?? '';
  assert.doesNotMatch(text, /WR|problem/);
  assert.equal(text, 'Your QB (+2.1) gives you an edge. Flex: you +8.6.');
  const legacy = [slotEdge('RB', 23.4, 4, 2), slotEdge('QB', 2.1, 1, 1), slotEdge('TE', 0.1, 1, 1), slotEdge('WR', -14.8, 3, 5)];
  const legacyText = edgeExplanation(legacy as never) ?? '';
  assert.doesNotMatch(legacyText, /WR|problem/);
  assert.equal(legacyText, 'Your QB (+2.1) gives you an edge. Flex: you +8.6.');
});

test('edgeExplanation: flex trail, equal counts, one-sided empty slot, flex-only', () => {
  assert.equal(
    edgeExplanation([slotEdge('RB', 1.5, 2, 2, { matched: true, slot_group: 'fixed' }), slotEdge('FLEX', -4.25, 3, 3, { matched: true, slot_group: 'flex' })] as never),
    'Your RBs (+1.5) give you an edge. Flex: you trail by 4.3.',
  );
  assert.equal(edgeExplanation([slotEdge('WR', 5, 3, 3)] as never), 'Your WRs (+5.0) give you an edge, and no position trails by more than a point.');
  assert.equal(
    edgeExplanation([slotEdge('TE', 10, 1, 0, { matched: true, slot_group: 'fixed' })] as never),
    'Your TE (+10.0) gives you an edge, and no position trails by more than a point.',
  );
  assert.equal(
    edgeExplanation([slotEdge('QB', 0.2, 1, 1, { matched: true, slot_group: 'fixed' }), slotEdge('FLEX', 0.4, 2, 2, { matched: true, slot_group: 'flex' })] as never),
    'Fixed positions are level. Flex is level.',
  );
  assert.equal(edgeExplanation([slotEdge('FLEX', 6, 2, 2, { matched: true, slot_group: 'flex' })] as never), 'Flex: you +6.0.');
});

test('matchupVerdict follows the win probability', () => {
  const base = { game_state: 'pregame', real_comparison: null } as never;
  const favored = { ...(base as object), win_probability: { available: true, probability: 0.64 } } as never;
  const under = { ...(base as object), win_probability: { available: true, probability: 0.3 } } as never;
  assert.equal(matchupVerdict(favored).headline, "You're favored to win.");
  assert.equal(matchupVerdict(under).tone, 'risk');
});

test('lineupPlayerPoints: real points once started, projection before, bye noted', () => {
  const proj = { status: 'ok', point_estimate: 12.5 };
  assert.deepEqual(lineupPlayerPoints({ game_started: true, actual_points: 3, projection: proj } as never), {
    value: 3,
    kind: 'pts',
    note: null,
  });
  assert.equal(lineupPlayerPoints({ game_started: false, actual_points: 0, projection: proj } as never).value, 12.5);
  assert.equal(lineupPlayerPoints({ projection: { status: 'bye_week' } } as never).note, 'bye');
});

test('lineupPlayerPoints / lineupTotals: totals sum the mean-calibrated projection, start/sit keeps the point estimate', () => {
  const withMean = (point: number, mean: number | undefined) =>
    ({ game_started: false, actual_points: 0, projection: { status: 'ok', point_estimate: point, mean_estimate: mean } }) as never;
  assert.equal(lineupPlayerPoints(withMean(9.5, 10.2)).value, 9.5);
  assert.equal(lineupPlayerPoints(withMean(9.5, 10.2), 'mean').value, 10.2);
  assert.equal(lineupPlayerPoints(withMean(9.5, undefined), 'mean').value, 9.5);
  assert.deepEqual(
    lineupTotals([
      { slot: 'QB', mine: withMean(10, 11), opponent: withMean(9, 9) },
      { slot: 'WR', mine: withMean(8, 9), opponent: withMean(7, undefined) },
    ]),
    { mine: 20, opponent: 16, margin: 4 },
  );
});

test('lineupComparisonRows zips by slot and keeps empty slots', () => {
  const p = (id: string, slot: string) => ({ player_id: id, slot }) as never;
  const rows = lineupComparisonRows([p('a', 'QB'), p('b', 'RB')], [p('c', 'QB')], ['WR'], []);
  assert.deepEqual(
    rows.map((r) => [r.slot, r.mine === 'empty' ? 'empty' : (r.mine as never as { player_id: string } | null)?.player_id ?? null]),
    [['QB', 'a'], ['RB', 'b'], ['WR', 'empty']],
  );
});

test('moveOverLine covers empty slot, bye and projection', () => {
  const start = { player_id: 'x', name: 'X' } as never;
  assert.match(moveOverLine({ slot: 'RB', start, over: null, over_reason: 'empty_slot', gain: 5, locked: false }), /empty RB/);
  const over = { name: 'Y', points: 7.4, injury_label: '' } as never;
  assert.equal(
    moveOverLine({ slot: 'RB', start, over, over_reason: null, gain: 1, locked: false }),
    'Over Y (Proj 7.4)',
  );
  assert.equal(
    moveOverLine({ slot: 'RB', start, over, over_reason: 'bye_week', gain: 1, locked: false }),
    'Over Y (on bye)',
  );
});

test("matchupNextAction gives every dead end one next step", () => {
  assert.equal(matchupNextAction("no_current_week").action, "dashboard");
  assert.equal(matchupNextAction("no_current_week").subtitle, "Check back when the season starts.");
  assert.equal(matchupNextAction("not_a_member_of_league").action, "connect");
  assert.equal(matchupNextAction("something_new").action, "retry");
  assert.equal(matchupActionLabel("retry"), "Try again");
});

test('headToHeadShare and rowWinner handle missing and zero numbers', () => {
  assert.equal(headToHeadShare(10, 30), 25);
  assert.equal(headToHeadShare(null, 30), null);
  assert.equal(headToHeadShare(0, 0), null);
  assert.equal(rowWinner(12.04, 12.0), 'tie');
  assert.equal(rowWinner(15, 12), 'mine');
  assert.equal(rowWinner(null, 12), null);
});

test('lineupTotals sums only players with a number', () => {
  const p = (pts: number) => ({ actual_points: pts, game_started: true }) as never;
  const totals = lineupTotals([
    { slot: 'QB', mine: p(20), opponent: p(15) },
    { slot: 'RB', mine: 'empty', opponent: null },
  ]);
  assert.deepEqual(totals, { mine: 20, opponent: 15, margin: 5 });
});

test('moveOverParts splits the over line around the benched name so it can open the quick view', () => {
  const start = { player_id: 's', name: 'Start Guy', position: 'RB', team: 'SF', tier: null, slot: 'RB', points: 9, projection_status: 'ok', injury_label: '' };
  const over = { ...start, player_id: 'o', name: 'Bench Guy', points: 4.7 };
  assert.deepEqual(moveOverParts({ slot: 'RB', start, over, over_reason: null, gain: 1, locked: false } as never), { before: 'Over ', name: 'Bench Guy', after: ' (Proj 4.7)' });
  assert.equal(moveOverParts({ slot: 'RB', start, over: null, over_reason: 'empty_slot', gain: 5, locked: false } as never).name, null);
});
