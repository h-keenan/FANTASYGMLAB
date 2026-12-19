import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HOME_SNAPSHOT_MAX_AGE_MS, parseHomeSnapshot, serializeHomeSnapshot } from './homeSnapshot.ts';

test('round-trips leagues and me', () => {
  const raw = serializeHomeSnapshot([{ id: '1' }], { tier: 'free' }, 1000);
  assert.deepEqual(parseHomeSnapshot(raw, 2000), { leagues: [{ id: '1' }], me: { tier: 'free' }, savedAt: 1000 });
});

test('an empty league list is a valid snapshot', () => {
  assert.deepEqual(parseHomeSnapshot(serializeHomeSnapshot([], null, 1000), 1000)?.leagues, []);
});

test('rejects missing, malformed, wrong-shape, expired and future copies', () => {
  assert.equal(parseHomeSnapshot(null), null);
  assert.equal(parseHomeSnapshot('{nope'), null);
  assert.equal(parseHomeSnapshot('{"leagues":"x","savedAt":1}', 1), null);
  assert.equal(parseHomeSnapshot(serializeHomeSnapshot([], null, 0), HOME_SNAPSHOT_MAX_AGE_MS + 1), null);
  assert.equal(parseHomeSnapshot(serializeHomeSnapshot([], null, 10_000_000), 0), null);
});
