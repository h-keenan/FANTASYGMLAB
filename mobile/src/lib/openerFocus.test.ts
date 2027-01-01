import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createOpenerTracker, OPENER_WINDOW_MS } from './openerFocus.ts';

test('a pop-up opened just after a press gets that control as its opener', () => {
  const tracker = createOpenerTracker<string>();
  tracker.note('filters-button', 1000);
  assert.equal(tracker.recent(1400), 'filters-button');
});

test('a pop-up that opens long after the press (it opened by itself) has no opener', () => {
  const tracker = createOpenerTracker<string>();
  tracker.note('filters-button', 1000);
  assert.equal(tracker.recent(1000 + OPENER_WINDOW_MS + 1), null);
});

test('the latest press wins, and nothing is returned before any press', () => {
  const tracker = createOpenerTracker<string>();
  assert.equal(tracker.recent(5), null);
  tracker.note('a', 10);
  tracker.note('b', 20);
  assert.equal(tracker.recent(30), 'b');
  tracker.clear();
  assert.equal(tracker.recent(30), null);
});
