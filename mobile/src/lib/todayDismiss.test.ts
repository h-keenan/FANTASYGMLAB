// Run with: node --experimental-strip-types --test src/lib/todayDismiss.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TODAY_MODULE_IDS,
  decideDismiss,
  dismissDrag,
  dismissModule,
  dismissedCount,
  dismissedIds,
  isDismissed,
  resetDismissedForTests,
  restoreDismissed,
  restoreLabel,
  subscribeDismissed,
} from './todayDismiss.ts';

test('dismisses, counts and restores per league', () => {
  resetDismissedForTests();
  dismissModule('L1', 'hero');
  dismissModule('L1', 'hero');
  dismissModule('L1', 'matchup');
  dismissModule('L2', 'hero');
  assert.equal(dismissedCount('L1'), 2);
  assert.equal(isDismissed('L1', 'matchup'), true);
  assert.equal(isDismissed('L2', 'matchup'), false);
  restoreDismissed('L1');
  assert.equal(dismissedCount('L1'), 0);
  assert.equal(dismissedCount('L2'), 1);
  resetDismissedForTests();
});

test('stable snapshot until a change, and subscribers are notified', () => {
  resetDismissedForTests();
  const a = dismissedIds('L1');
  assert.equal(dismissedIds('L1'), a);
  let calls = 0;
  const off = subscribeDismissed(() => { calls += 1; });
  dismissModule('L1', 'also');
  assert.equal(calls, 1);
  assert.notEqual(dismissedIds('L1'), a);
  restoreDismissed('L1');
  restoreDismissed('L1');
  assert.equal(calls, 2);
  off();
  dismissModule('L1', 'also');
  assert.equal(calls, 2);
  resetDismissedForTests();
});

test('restore label and module ids', () => {
  assert.equal(restoreLabel(0), null);
  assert.equal(restoreLabel(3), 'Show 3 dismissed');
  assert.ok(TODAY_MODULE_IDS.includes('hero'));
});

test('decideDismiss only commits a clear leftward horizontal swipe', () => {
  assert.equal(decideDismiss(-120, 4, 0), true);
  assert.equal(decideDismiss(-40, 2, -0.8), true);
  assert.equal(decideDismiss(-30, 2, -0.1), false);
  assert.equal(decideDismiss(120, 0, 1), false);
  assert.equal(decideDismiss(-100, 90, -1), false);
  assert.equal(dismissDrag(40), 0);
  assert.equal(dismissDrag(-40), -40);
});
