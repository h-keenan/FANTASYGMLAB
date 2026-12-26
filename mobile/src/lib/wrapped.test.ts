import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeWrappedDeck, wrappedGradeTone, wrappedShareModel, wrappedShareText, wrappedShortName, wrappedView } from './wrapped.ts';

const P = { id: '1', headshot_id: '1', name: 'Marcus Hale', pos: 'RB', team: 'MIA' };
const card = (id: string, data: Record<string, unknown> | null, extra = {}) => ({ id, eyebrow: 'E', title: 'T', sub: null, pro: false, locked: false, data, ...extra });

test('short names are J. Surname', () => {
  assert.equal(wrappedShortName('Jalen Pruitt'), 'J. Pruitt');
  assert.equal(wrappedShortName('Marvin Harrison Jr.'), 'M. Harrison Jr.');
});

test('a grade is never red', () => {
  for (const g of ['A', 'B-', 'C', 'D', 'F']) assert.ok(['good', 'warm', 'neutral'].includes(wrappedGradeTone(g)));
});

test('deck parsing drops junk and bust carries the why', () => {
  assert.equal(normalizeWrappedDeck({ cards: [] }), null);
  const deck = normalizeWrappedDeck({ cards: [{ id: 'bust', data: { player: P, projected: 168, actual: 115.6, over_proj: -52.4, why: 'Missed 5 games: hamstring' } }] });
  assert.equal(deck?.cards.length, 1);
  const v = wrappedView(card('bust', { player: P, projected: 168, actual: 115.6, over_proj: -52.4, why: 'Missed 5 games: hamstring' }));
  assert.equal(v.kind, 'hero');
  if (v.kind === 'hero') assert.equal(v.hero, '-52.4');
});

test('locked cards have a teaser and no data; share text names the team', () => {
  const v = wrappedView(card('trades', null, { locked: true, pro: true }));
  assert.equal(v.kind, 'locked');
  const text = wrappedShareText(wrappedShareModel(card('luck', { actual_wins: 9, expected_wins: 10.6, diff: -1.6, games: 14 }), { season_label: 'S1', team_name: 'Comets' }));
  assert.match(text, /Comets/);
});

test('bench, playoff and best-move cards reuse the shared views for the single-card share image', () => {
  const bench = card('bench', { left_total: 86.4, per_week: 6.2, weeks: 14, started_pct: 94, cost_wins: 2, miss: { player: P, week: 9, pts: 24.6 } });
  const v = wrappedView(bench);
  assert.equal(v.kind, 'hero');
  if (v.kind === 'hero') {
    assert.equal(v.hero, '86.4');
    assert.equal(v.chip, '94% of your best lineup');
    assert.deepEqual(v.rows, [{ label: 'Per week', value: '6.2 pts' }, { label: 'Weeks it cost a win', value: '2' }]);
    assert.equal(v.foot, 'Wk 9 \u00b7 sat on your bench and scored 24.6');
  }
  assert.equal(wrappedShareModel(bench, { season_label: '2026', team_name: 'Comets' }).players.length, 1);
  assert.equal(wrappedView(card('bench', { left_total: null })).kind, 'locked');
  const po = wrappedView(card('playoffs', { seed: 3, outcome: 'Won the title', rounds: [{ week: 16, round: 'Semifinal', result: 'win', pts: 132.4, opp_pts: 118.9, opponent: 'Ghosts' }, { week: 17, round: 'Bye', result: 'bye' }] }));
  assert.equal(po.kind, 'blocks');
  if (po.kind === 'blocks') assert.deepEqual(po.blocks.map((b) => [b.label, b.badge, b.hero, b.tone]), [['Semifinal', 'Win \u00b7 Wk 16', '132.4', 'good']]);
  assert.equal(wrappedView(card('playoffs', { rounds: [] })).kind, 'locked');
  const trade = wrappedView(card('bestmove', { type: 'trade', week: 5, net: 58.3, grade: 'A', got: [P], sent: [] }));
  assert.equal(trade.kind, 'trades');
  if (trade.kind === 'trades') assert.equal(trade.sides[0].net, '+58.3 pts net');
  const pick = wrappedView(card('bestmove', { type: 'pickup', week: 3, net: 41, player: P, dropped: null }));
  assert.equal(pick.kind, 'hero');
  if (pick.kind === 'hero') assert.equal(pick.chip, 'Pickup Wk 3');
});
