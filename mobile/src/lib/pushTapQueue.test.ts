// Run with: node --experimental-strip-types --test src/lib/pushTapQueue.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { createPushTapQueue } from './pushTapQueue.ts';

function setup() {
  const state = { ready: false };
  const routed: unknown[] = [];
  const q = createPushTapQueue({ isNavigatorReady: () => state.ready, route: (d) => routed.push(d) });
  return { state, routed, q };
}
const injury = { league_id: 'L1', category: 'injury', player_id: 'p9' };

test('cold start: tap before navigator ready is remembered, then routed once when ready and gate open', () => {
  const { state, routed, q } = setup();
  q.enqueue(injury, 'n1');
  assert.deepEqual(routed, []);
  assert.equal(q.isHoldingScreen(), true);
  q.setGateOpen(true);
  assert.deepEqual(routed, []); // navigator still not ready
  state.ready = true;
  q.flush();
  assert.deepEqual(routed, [injury]);
  q.flush();
  assert.equal(routed.length, 1);
});

test('tap waits for the auth/onboarding gate even when the navigator is ready', () => {
  const { state, routed, q } = setup();
  state.ready = true;
  q.enqueue(injury, 'n1');
  assert.deepEqual(routed, []);
  q.setGateOpen(true);
  assert.deepEqual(routed, [injury]);
});

test('warm app: ready and gate open routes immediately', () => {
  const { state, routed, q } = setup();
  state.ready = true;
  q.setGateOpen(true);
  q.enqueue(injury, 'n1');
  assert.deepEqual(routed, [injury]);
});

test('background tap after an earlier tap routes the new one; same id is not routed twice', () => {
  const { state, routed, q } = setup();
  state.ready = true;
  q.setGateOpen(true);
  q.enqueue(injury, 'n1');
  q.enqueue(injury, 'n1'); // listener + getLastNotificationResponse for the same notification
  q.releaseScreen();
  const other = { league_id: 'L1', category: 'injury', player_id: 'p2' };
  q.enqueue(other, 'n2');
  assert.deepEqual(routed, [injury, other]);
});

test('a newer tap replaces a still-pending one', () => {
  const { state, routed, q } = setup();
  q.enqueue({ player_id: 'a' }, 'a');
  q.enqueue({ player_id: 'b' }, 'b');
  state.ready = true;
  q.setGateOpen(true);
  assert.deepEqual(routed, [{ player_id: 'b' }]);
});

test('launch popups are held while a tap is pending and after delivery until the app backgrounds', () => {
  const { state, q } = setup();
  let notified = 0;
  q.subscribe(() => notified++);
  assert.equal(q.isHoldingScreen(), false);
  q.enqueue(injury, 'n1');
  state.ready = true;
  q.setGateOpen(true);
  assert.equal(q.isHoldingScreen(), true);
  q.releaseScreen();
  assert.equal(q.isHoldingScreen(), false);
  assert.ok(notified > 0);
});

test('releaseScreen never releases while a tap is still pending', () => {
  const { q } = setup();
  q.enqueue(injury, 'n1');
  q.releaseScreen();
  assert.equal(q.isHoldingScreen(), true);
});

test('a throwing route does not break the queue', () => {
  const q = createPushTapQueue({
    isNavigatorReady: () => true,
    route: () => {
      throw new Error('boom');
    },
  });
  q.setGateOpen(true);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.doesNotThrow(() => q.enqueue(injury, 'n1'));
  } finally {
    console.warn = warn;
  }
});
