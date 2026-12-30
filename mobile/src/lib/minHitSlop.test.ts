import test from 'node:test';
import assert from 'node:assert/strict';

import { minHitSlop } from './minHitSlop.ts';

test('a small control gets slop up to 44 on each axis', () => {
  assert.deepEqual(minHitSlop(60, 26), { top: 9, bottom: 9, left: 0, right: 0 });
  assert.deepEqual(minHitSlop(20, 20), { top: 12, bottom: 12, left: 12, right: 12 });
});
test('a control that already reaches 44 needs none', () => {
  assert.equal(minHitSlop(120, 44), undefined);
});
test('never less than the slop the caller asked for', () => {
  assert.deepEqual(minHitSlop(120, 44, 6), { top: 6, bottom: 6, left: 6, right: 6 });
  assert.deepEqual(minHitSlop(60, 40, { left: 10 }), { top: 2, bottom: 2, left: 10, right: 0 });
});
