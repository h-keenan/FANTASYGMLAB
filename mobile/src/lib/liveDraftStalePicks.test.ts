import assert from 'node:assert/strict';
import { test } from 'node:test';

import { splitStalePicks, stalePicksNotice } from './liveDraftStalePicks.ts';

test('picks that are no longer open are split off', () => {
  const { kept, removed } = splitStalePicks(new Set(['pick:1', 'pick:2']), new Set(['pick:2', 'pick:3']));
  assert.deepEqual([...kept], ['pick:2']);
  assert.deepEqual(removed, ['pick:1']);
});

test('nothing is removed when every pick is still open', () => {
  const { kept, removed } = splitStalePicks(new Set(['pick:2']), new Set(['pick:2']));
  assert.equal(kept.size, 1);
  assert.deepEqual(removed, []);
});

test('the notice names each pick once and is empty when nothing was removed', () => {
  assert.equal(stalePicksNotice([]), null);
  assert.equal(stalePicksNotice(['1.02', '1.02', '1.03']), 'These picks were just made, so they came off the trade: 1.02, 1.03.');
});
