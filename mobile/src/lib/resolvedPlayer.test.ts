import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isResolvingPlayer, resolvePlayer } from './resolvedPlayer.ts';
import { stubPlayer } from './playerQuickView.ts';

test('a fetched value fills what a stub leaves empty, and a missing fetched field never erases the route value', () => {
  const stub = { ...stubPlayer({ player_id: 'p1', name: 'A', position: 'WR', team: 'X' }), age: 25 };
  const fetched = { ...stubPlayer({ player_id: 'p1' }), tier: 'Core Starter', score: 71, injury_status: 'Questionable', age: null, name: null };
  const merged = resolvePlayer(stub, fetched as never);
  assert.equal(merged.tier, 'Core Starter');
  assert.equal(merged.score, 71);
  assert.equal(merged.injury_status, 'Questionable');
  assert.equal(merged.age, 25);
  assert.equal(merged.name, 'A');
});

test('with nothing fetched the route player is returned as is', () => {
  const stub = stubPlayer({ player_id: 'p1', name: 'A' });
  assert.equal(resolvePlayer(stub, null), stub);
});

test('only a stub whose read has not settled is resolving', () => {
  const stub = stubPlayer({ player_id: 'p1', name: 'A' });
  assert.equal(isResolvingPlayer(stub, false), true);
  assert.equal(isResolvingPlayer(stub, true), false);
  assert.equal(isResolvingPlayer({ ...stub, tier: 'x' }, false), false);
});

test('a recovered player loses the old injury the page was opened with', () => {
  const opened = { ...stubPlayer({ player_id: 'p1', name: 'A' }), injury_status: 'Questionable' };
  const fetched = { ...stubPlayer({ player_id: 'p1', name: 'A' }), injury_status: null };
  assert.equal(resolvePlayer(opened, fetched as never).injury_status, null);
});
