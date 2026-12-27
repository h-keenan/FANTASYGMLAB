// Run with: node --experimental-strip-types --test src/lib/deskPanels.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deskIsLive, deskPanels, deskPanelsFor, updatedAgo } from './deskPanels.ts';
import { defaultDeskLayout, moveSection, toggleSection } from './deskSections.ts';

const rec = { record_label: '6-2', wins: 6, losses: 2, ties: 0, standing_rank: 3, team_count: 12, standings_available: true };
const player = { player_id: '4984', name: 'J. Allen', position: 'QB', team: 'BUF', status: 'live', kickoff_at: null, points: 21.8 };
const win = { league_id: 'a', league_name: 'Sunday Regulars', record: rec, matchup: { status: 'live', result: 'winning', points: 57.7, opponent_points: 49, opponent_name: 'R' }, playing_today: [player] };
const lose = { league_id: 'b', league_name: 'Work League', record: rec, matchup: { status: 'live', result: 'losing', points: 41.2, opponent_points: 60.8, opponent_name: 'M' } };
const games = [{ away: 'NE', home: 'BUF', away_score: 17, home_score: 24, state: 'in', label: 'Q4 2:11' }];
const g = (leagues: object[], extra: object = {}) => ({ leagues, ...extra }) as never;
const ids = (list: Array<{ id: string }>) => list.map((p) => p.id);

test('one panel per league with score, line and the starter on his team', () => {
  const panels = deskPanelsFor('league_scores', g([win, lose]), 'advanced');
  assert.deepEqual(ids(panels), ['league:a', 'league:b']);
  const first = panels[0];
  assert.ok(first.kind === 'league');
  assert.equal(first.row.mine, '57.7');
  assert.equal(first.starter?.team, 'BUF');
  assert.equal(first.target.kind, 'home');
});

test('before kickoff the line is the kickoff time, never 0.0', () => {
  const soon = { league_id: 'k', league_name: 'Family Dynasty', record: rec, matchup: { status: 'pregame', next_kickoff_at: '2026-09-13T00:20:00Z' } };
  const [p] = deskPanelsFor('league_scores', g([soon]), 'advanced', { timeZone: 'UTC' });
  assert.ok(p.kind === 'league');
  assert.match(p.line, /Kickoff \d+:\d\d/);
  assert.equal(p.row.mine, null);
});

test('Beginner shows one matchup', () => {
  assert.deepEqual(ids(deskPanelsFor('league_scores', g([{ league_id: 'z', league_name: 'Z', record: rec }, win, lose]), 'beginner')), ['league:a']);
});

test('Your players carries live points and opens the Matchup of his league', () => {
  const [p] = deskPanelsFor('players_on_now', g([win]), 'advanced');
  assert.ok(p.kind === 'players');
  assert.equal(p.line, '1 playing');
  assert.equal(p.players[0].points, 21.8);
  assert.equal(p.target.kind, 'matchup');
});

test('NFL games: scores only once started; none means no panel', () => {
  const [p] = deskPanelsFor('nfl_games', g([win], { nfl_games: [...games, { away: 'CIN', home: 'PIT', away_score: null, home_score: null, state: 'pre', label: null }] }), 'advanced');
  assert.ok(p.kind === 'games');
  assert.equal(p.games[0].homeScore, 24);
  assert.equal(p.games[1].awayScore, null);
  assert.deepEqual(deskPanelsFor('nfl_games', g([win]), 'advanced'), []);
});

test('no Needs attention panel; trades, waivers, news start off and can be switched on', () => {
  const rich = { ...win, action: { kind: 'lineup', headline: 'x', why: 'w', route: 'matchup', player_id: '1' }, trade: { headline: 'J. Cook for C. Lamb', partner_team_name: 'X' }, waiver: { player_id: 'w', name: 'Brock Bowers', position: 'TE', team: 'LV', reason: 'r' }, news: { news_count: 1, injury_count: 0 } };
  assert.deepEqual(deskPanelsFor('needs_attention', g([rich]), 'advanced'), []);
  assert.deepEqual(ids(deskPanels(g([rich], { nfl_games: games }), defaultDeskLayout(), 'advanced')), ['league:a', 'players_on_now', 'nfl_games']);
  const on = ['trade_ideas', 'waiver_targets', 'news'].reduce((l, id) => toggleSection(l, id, true, 1), defaultDeskLayout());
  assert.deepEqual(ids(deskPanels(g([rich], { nfl_games: games }), on, 'advanced')), ['league:a', 'players_on_now', 'nfl_games', 'trade_ideas', 'waiver_targets', 'news']);
});

test('order and off come from the saved layout; polling needs something live', () => {
  const base = g([win], { nfl_games: games });
  assert.deepEqual(ids(deskPanels(base, toggleSection(defaultDeskLayout(), 'league_scores', false, 1), 'advanced')), ['players_on_now', 'nfl_games']);
  assert.equal(ids(deskPanels(base, moveSection(defaultDeskLayout(), 'nfl_games', -2, 2, 'advanced'), 'advanced'))[0], 'nfl_games');
  assert.equal(deskIsLive(g([win])), true);
  assert.equal(deskIsLive(g([lose], { nfl_games: [{ ...games[0], state: 'post' }] })), false);
});

test('Updated N min ago', () => {
  const now = new Date('2026-09-13T20:00:00Z');
  assert.equal(updatedAgo('2026-09-13T19:58:00Z', now), 'Updated 2 min ago');
  assert.equal(updatedAgo(undefined, now), '');
});
