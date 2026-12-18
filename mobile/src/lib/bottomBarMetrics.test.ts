import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAR_CONTENT_CLEARANCE, BAR_METRICS, BAR_PILL_HEIGHT, barContentClearance, barPillBottomOffset } from './bottomBarMetrics.ts';

test('the pill rests low inside the safe area, clear of the home indicator', () => {
  assert.equal(barPillBottomOffset(34), 18); // was 34 in the app (and 42 on web)
  assert.equal(barPillBottomOffset(0), BAR_METRICS.pillBottomGap);
  assert.equal(barPillBottomOffset(10), BAR_METRICS.pillBottomGap);
  assert.equal(barPillBottomOffset(48), 32);
  assert.ok(barPillBottomOffset(34) > 13, 'clears the ~13pt home indicator zone');
});

test('buttons, orb and padding keep their sizes', () => {
  assert.equal(BAR_PILL_HEIGHT, 54);
  assert.ok(BAR_METRICS.buttonMinHeight >= 44 && BAR_METRICS.orbSize >= 44);
});

test('content clearance is never less than pill + orb overhang + gap', () => {
  for (const inset of [0, 10, 20, 34, 48]) {
    assert.ok(barContentClearance(inset) >= BAR_PILL_HEIGHT + BAR_METRICS.orbSize + BAR_METRICS.orbGap + BAR_METRICS.pillBottomGap);
    assert.ok(barContentClearance(inset) >= BAR_CONTENT_CLEARANCE);
  }
  assert.equal(barContentClearance(34), 18 + 54 + 56 + 4);
});
