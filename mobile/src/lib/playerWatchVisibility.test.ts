import assert from 'node:assert/strict';
import test from 'node:test';

import { showWatchToggle } from './playerWatchVisibility.ts';

test('no toggle until the watchlist is read', () => {
  assert.equal(showWatchToggle(null, false), false);
  assert.equal(showWatchToggle(null, true), false);
});

test('a player who is not on your roster can be watched, one who is on it cannot', () => {
  assert.equal(showWatchToggle(false, false), true);
  assert.equal(showWatchToggle(false, null), true);
  assert.equal(showWatchToggle(false, true), false);
});

test('a rostered player already on the watchlist keeps the toggle so he can be removed', () => {
  assert.equal(showWatchToggle(true, true), true);
  assert.equal(showWatchToggle(true, false), true);
});
