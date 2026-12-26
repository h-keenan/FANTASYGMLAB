import assert from 'node:assert/strict';
import test from 'node:test';

import { gainChip, heroPickView, maxPickGain, moreCountLabel, neverPlayedChip, pickRowView, seeAllLabel, topCountLabel, type PickLike } from './waiverPickView.ts';

const short = (n: string | null | undefined) => (n ? `${n[0]}. ${n.split(' ').slice(1).join(' ')}` : 'Player');

function pick(extra: Partial<PickLike> = {}): PickLike {
  return {
    player_id: 'p1', name: 'Tyrone Johnson', team: 'NYG', position: 'TE', age: 24, value: 2304, value_delta: 1196, acquisition: 'free_agent_now',
    evidence: { ppg: 6.2, position_rank: 3, cost: { text: '' }, usage: null },
    add_drop: { drop: { name: 'Andrei Iosivas' }, drop_cost: { value: 1108 } },
    ...extra,
  };
}

test('hero: green gain and a drop-versus-add split', () => {
  const v = heroPickView(pick(), short);
  assert.equal(v.title, 'Add T. Johnson');
  assert.equal(v.subtitle, 'NYG · TE · free agent, no bid');
  assert.deepEqual(v.gain, { value: '+1,196', label: 'value' });
  assert.equal(v.split?.dropLabel, 'Drop A. Iosivas 1,108');
  assert.equal(v.split?.addLabel, 'T. Johnson 2,304');
});

test('hero: no gain or split when there is nothing to show', () => {
  const v = heroPickView(pick({ value_delta: -50, add_drop: { drop: null, drop_cost: null } }), short);
  assert.equal(v.gain, null);
  assert.equal(v.split, null);
});

test('a flat or negative gain is neutral, never a loss color', () => {
  assert.deepEqual(gainChip(545), { label: '+545 value', tone: 'positive' });
  assert.deepEqual(gainChip(-120), { label: '-120 value', tone: 'neutral' });
  assert.equal(gainChip(null), null);
});

test('row bars scale against the biggest gain; sub line', () => {
  const items = [pick({ value_delta: 545 }), pick({ value_delta: 272 })];
  const max = maxPickGain(items);
  assert.equal(pickRowView(items[0], short, max).gainFill, 1);
  assert.equal(pickRowView(items[0], short, max).sub, 'NYG · 24 · TE3');
});

test('top-3 header and See all row copy', () => {
  assert.equal(topCountLabel(6), 'top 3 of 6');
  assert.equal(topCountLabel(3), null);
  assert.equal(seeAllLabel('dynasty upside', 6, 3, false), 'See all 6 dynasty upside');
  assert.equal(seeAllLabel('dynasty upside', 6, 3, true), 'Show fewer');
  assert.equal(moreCountLabel(6), '3 more');
});

test('labels a dynasty stash with no NFL game in a neutral chip, and nobody else', () => {
  assert.deepEqual(neverPlayedChip({ never_played: true }), { label: "Hasn't played an NFL game yet", tone: 'neutral' });
  assert.equal(neverPlayedChip({}), null);
  assert.equal(neverPlayedChip({ never_played: false }), null);
});
