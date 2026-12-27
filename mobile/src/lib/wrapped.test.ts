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

import { wrappedSeasonStats } from './wrapped.ts';

const benchData = {
  left_total: 58.4, per_week: 4.2, weeks: 14, started_pct: 96, cost_wins: 2, cost_weeks: [3, 6], miss: null,
  your_points: 1624.8, best_possible: 1683.2,
  top_misses: [{ player: P, week: 6, slot: 'WR', pts: 19.4 }],
  week_rows: [{ week: 1, pts: 100, best: 110.5, left: 10.5 }],
};

test('season stats reads the bench and luck cards with the new fields', () => {
  const v = wrappedSeasonStats({ team_name: 'Dogs', cards: [card('bench', benchData), card('luck', { actual_wins: 9, expected_wins: 7, diff: 2, games: 14 })] });
  assert.equal(v.sub, '14 weeks played');
  assert.equal(v.bench?.chip, '58.4 pts');
  assert.equal(v.bench?.yourPoints, '1624.8');
  assert.equal(v.bench?.bestPossible, '1683.2');
  assert.equal(v.bench?.misses[0].gain, '+19.4');
  assert.equal(v.bench?.misses[0].line, 'Week 6, sat on your bench, WR');
  assert.equal(v.bench?.weeks[0].left, '10.5');
  assert.equal(v.luck?.chip, '+2.0 wins');
  assert.equal(v.luck?.chipTone, 'good');
});

test('season stats never invents: missing or locked cards and old payloads', () => {
  assert.deepEqual(wrappedSeasonStats({ team_name: 'T', cards: [] }).bench, null);
  assert.equal(wrappedSeasonStats({ team_name: 'T', cards: [card('bench', benchData, { locked: true })] }).bench, null);
  const old = wrappedSeasonStats({ team_name: 'T', cards: [card('bench', { left_total: 5, per_week: 1, weeks: 5, cost_wins: 0 })] });
  assert.equal(old.bench?.yourPoints, null);
  assert.deepEqual(old.bench?.misses, []);
  const unlucky = wrappedSeasonStats({ team_name: 'T', cards: [card('luck', { actual_wins: 5, expected_wins: 7, diff: -2, games: 14 })] });
  assert.equal(unlucky.luck?.chipTone, 'neutral');
});
