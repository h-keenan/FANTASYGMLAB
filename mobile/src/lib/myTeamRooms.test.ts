import assert from 'node:assert/strict';
import test from 'node:test';

import { belowLeagueMedian, buildRoomStrength } from './myTeamRooms.ts';

const p = (id: string, position: string, overall: number | null, extra = {}) => ({ player_id: id, position, overall_rating: overall, ...extra });
const roster = [p('1', 'WR', 86), p('2', 'WR', 80), p('3', 'WR', 74), p('4', 'WR', 40), p('5', 'RB', 80), p('6', 'RB', 60), p('7', 'QB', 70), p('8', 'QB', 68), p('9', 'QB', 10)];

test('room depth averages the top 3 (top 2 for QB), not the best starter', () => {
  const bars = buildRoomStrength({ roster, starters: [] });
  assert.deepEqual(bars.map((b) => [b.position, b.value]), [['WR', 80], ['RB', 70], ['QB', 69]]);
});

test('a room with no ratings is left out and no median tick is invented', () => {
  const bars = buildRoomStrength({ roster: [...roster, p('10', 'TE', null), p('11', 'TE', 0)], starters: [] });
  assert.equal(bars.some((b) => b.position === 'TE'), false);
  assert.equal(bars[0].median, null);
  assert.equal(buildRoomStrength({ roster, starters: [], medians: { WR: 77 } })[0].median, 77);
});

test('at most two callouts, weakest rooms first, from real fields', () => {
  const needs = {
    positions: [
      { position: 'WR', slot_ranks: [{ rank: 11, of: 12 }] },
      { position: 'RB', slot_ranks: [{ rank: 10, of: 12 }] },
      { position: 'QB', slot_ranks: [{ rank: 12, of: 12 }] },
    ],
  };
  const bars = buildRoomStrength({ roster, starters: [p('7', 'QB', 70, { injury_label: 'Questionable' })], needs });
  assert.equal(bars.filter((b) => b.callout).length, 2);
  assert.equal(bars.find((b) => b.position === 'QB')?.callout, 'Starter at risk');
  assert.equal(bars.find((b) => b.position === 'RB')?.callout, 'Below league median');
  assert.equal(bars.find((b) => b.position === 'WR')?.callout, null);
});

test('below league median needs slot ranks in the bottom half', () => {
  assert.equal(belowLeagueMedian(null), false);
  assert.equal(belowLeagueMedian([{ rank: 6, of: 12 }]), false);
  assert.equal(belowLeagueMedian([{ rank: 9, of: 12 }]), true);
});
