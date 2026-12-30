import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keyPlayersPlan, keyPlayersPollMs } from './gameKeyPlayers.ts';
import type { GameKeyPlayers } from './deskTypes.ts';

const none = new Set<string>();
const live: GameKeyPlayers = {
  game_id: '2026_08_WAS_JAX', state: 'live', mode: 'performers',
  players: [
    { player_id: '1', name: 'Ann Alpha', position: 'QB', team: 'WAS', points: 25, stat_line: '20 of 30 passing, 300 yards, 3 passing TDs', touchdowns: 0 },
    { player_id: '6', name: 'Flo Zeta', position: 'WR', team: 'WAS', points: 6, stat_line: '1 catch for 2 yards, 1 TD', touchdowns: 1 },
  ],
  poll_hint_seconds: 30,
};

test('live list: points, stat line, yours marker, plain caption', () => {
  const plan = keyPlayersPlan({ data: live, pending: false, error: null, yoursIds: new Set(['6']) });
  assert.equal(plan.kind, 'list');
  if (plan.kind !== 'list') return;
  assert.equal(plan.title, 'Key players');
  assert.equal(plan.rows[0].points, '25.0');
  assert.equal(plan.rows[0].yours, false);
  assert.equal(plan.rows[1].yours, true);
  assert.equal(plan.rows[1].statLine, '1 catch for 2 yards, 1 TD');
  assert.equal(plan.refreshFailed, false);
});

test('a failed refresh keeps the last list and flags it', () => {
  const plan = keyPlayersPlan({ data: live, pending: false, error: new Error('x'), yoursIds: none });
  assert.equal(plan.kind === 'list' && plan.refreshFailed, true);
});

test('older server (404) hides the section; other failures say so in words', () => {
  assert.equal(keyPlayersPlan({ data: undefined, pending: false, error: { status: 404 }, yoursIds: none }).kind, 'hidden');
  const failed = keyPlayersPlan({ data: undefined, pending: false, error: { status: 500 }, yoursIds: none });
  assert.equal(failed.kind, 'failed');
  assert.equal(keyPlayersPlan({ data: undefined, pending: true, error: null, yoursIds: none }).kind, 'loading');
});

test('before kickoff: names only, never a zero or a stat line', () => {
  const watch: GameKeyPlayers = { game_id: 'g', state: 'before', mode: 'watch', players: [{ player_id: '7', name: 'Gus Eta', position: 'RB', team: 'JAX', points: null, stat_line: '' }] };
  const plan = keyPlayersPlan({ data: watch, pending: false, error: null, yoursIds: none });
  assert.equal(plan.kind === 'list' && plan.title, 'Players to watch');
  assert.equal(plan.kind === 'list' && plan.rows[0].points, null);
});

test('live numbers missing: a plain note, never old numbers; nothing reliable pre-game: no section', () => {
  const missing: GameKeyPlayers = { game_id: 'g', state: 'live', mode: 'none', reason: 'stats_unavailable', players: [] };
  const plan = keyPlayersPlan({ data: missing, pending: false, error: null, yoursIds: none });
  assert.equal(plan.kind, 'note');
  assert.equal(keyPlayersPlan({ data: { game_id: 'g', state: 'before', mode: 'none', reason: 'nothing_to_show', players: [] }, pending: false, error: null, yoursIds: none }).kind, 'hidden');
  assert.equal(keyPlayersPlan({ data: { game_id: 'g', state: null, mode: 'none', reason: 'unknown_game', players: [] }, pending: false, error: null, yoursIds: none }).kind, 'hidden');
});

test('performer numbers on a game that is not live or final are not shown', () => {
  const odd: GameKeyPlayers = { ...live, state: 'before' };
  assert.equal(keyPlayersPlan({ data: odd, pending: false, error: null, yoursIds: none }).kind, 'hidden');
});

test('polling only while the game is on, never faster than 15 seconds', () => {
  assert.equal(keyPlayersPollMs(live), 30000);
  assert.equal(keyPlayersPollMs({ ...live, poll_hint_seconds: 5 }), 15000);
  assert.equal(keyPlayersPollMs({ ...live, state: 'final' }), false);
  assert.equal(keyPlayersPollMs(undefined), false);
});
