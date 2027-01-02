// Run with: node --experimental-strip-types --test src/lib/settle.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSettleStore, SETTLE_DEADLINE_MS, settleReady } from './settle.ts';

test('not ready until the gate is open, its own sources answered and every reporting module answered', () => {
  const store = createSettleStore();
  assert.equal(settleReady(store.getSnapshot(), true), false);
  store.report('a', false);
  store.open();
  assert.equal(settleReady(store.getSnapshot(), true), false);
  store.report('a', true);
  assert.equal(settleReady(store.getSnapshot(), false), false);
  assert.equal(settleReady(store.getSnapshot(), true), true);
});

test('a dropped module stops waiting, and subscribers hear only real changes', () => {
  const store = createSettleStore();
  let heard = 0;
  store.subscribe(() => {
    heard += 1;
  });
  store.open();
  store.report('a', false);
  store.report('a', false);
  assert.equal(heard, 2);
  assert.equal(store.getSnapshot().pending, 1);
  store.drop('a');
  assert.equal(store.getSnapshot().pending, 0);
});

test('the deadline is between 1.5 and 2.5 seconds', () => {
  assert.ok(SETTLE_DEADLINE_MS >= 1500 && SETTLE_DEADLINE_MS <= 2500);
});
