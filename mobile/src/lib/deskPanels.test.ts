// Run with: node --experimental-strip-types --test src/lib/deskPanels.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deskPanel, deskPanels } from './deskPanels.ts';
import { defaultDeskLayout, moveSection, toggleSection } from './deskSections.ts';

const rec = { record_label: '6-2', wins: 6, losses: 2, ties: 0, standing_rank: 3, team_count: 12, standings_available: true };
const win = { league_id: 'a', league_name: 'Sunday Regulars', record: rec, matchup: { status: 'live', result: 'winning', points: 57.7, opponent_points: 49, opponent_name: 'R' } };
const lose = { league_id: 'b', league_name: 'Work League', record: rec, matchup: { status: 'live', result: 'losing', points: 41.2, opponent_points: 60.8, opponent_name: 'M' } };
const g = (...leagues: object[]) => ({ leagues }) as never;
const ids = (list: Array<{ id: string }>) => list.map((p) => p.id);

test('Leagues says how many are winning, from the glance only', () => {
  const p = deskPanel('league_scores', g(win, lose, { league_id: 'c', league_name: 'Family', record: rec }), 'advanced');
  assert.equal(p?.title, 'Leagues');
  assert.equal(p?.fact, '1 of 3');
  assert.equal(p?.line, 'winning');
});

test('a panel with no real data is left out, and nothing shows a zero for "not loaded"', () => {
  for (const id of ['needs_attention', 'players_on_now', 'trade_ideas', 'waiver_targets', 'news']) assert.equal(deskPanel(id, g(win), 'advanced'), null, id);
  assert.equal(deskPanel('league_scores', null, 'advanced'), null);
  for (const p of deskPanels(g(win), defaultDeskLayout(), 'advanced')) assert.notEqual(p.fact, '0');
});

test('advanced order and beginner order, and the To do title', () => {
  const rich = {
    ...win,
    action: { kind: 'lineup', headline: 'Check Matchup', why: 'w', route: 'matchup', player_id: 'p1' },
    lineup: { set: false },
    playing_today: [{ player_id: 'p9', name: 'J. Allen', position: 'QB', team: 'BUF', status: 'live', kickoff_at: null }],
    trade: { headline: 'J. Cook for C. Lamb', partner_team_name: 'X' },
    waiver: { player_id: 'w1', name: 'Brock Bowers', position: 'TE', team: 'LV', reason: 'r' },
    news: { news_count: 2, injury_count: 1 },
  };
  assert.deepEqual(ids(deskPanels(g(rich), defaultDeskLayout(), 'advanced')), ['league_scores', 'needs_attention', 'players_on_now', 'trade_ideas', 'waiver_targets', 'news']);
  const beginner = deskPanels(g(rich), defaultDeskLayout(), 'beginner');
  assert.deepEqual(ids(beginner), ['my_score', 'needs_attention', 'players_on_now', 'learn']);
  assert.equal(beginner[1].title, 'To do');
});

test('on/off and order come from the saved layout', () => {
  const rich = { ...win, action: { kind: 'lineup', headline: 'x', why: 'w', route: 'matchup', player_id: 'p1' } };
  assert.deepEqual(ids(deskPanels(g(rich), toggleSection(defaultDeskLayout(), 'league_scores', false, 1), 'advanced')), ['needs_attention']);
  assert.deepEqual(ids(deskPanels(g(rich), moveSection(defaultDeskLayout(), 'needs_attention', -1, 2, 'advanced'), 'advanced')), ['needs_attention', 'league_scores']);
});
