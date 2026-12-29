import assert from 'node:assert/strict';
import { test } from 'node:test';

import { simChecklistDetail } from './simChecklistDetail.ts';

test('one slot needs, several slots need', () => {
  assert.equal(simChecklistDetail('1 starter slot need attention (out, on bye or empty).'), '1 starter slot needs attention (out, on bye or empty).');
  assert.equal(simChecklistDetail('2 starter slots need attention (out, on bye or empty).'), '2 starter slots need attention (out, on bye or empty).');
});

test('the short form drops the parenthetical and keeps one full stop', () => {
  assert.equal(simChecklistDetail('1 starter slot need attention (out, on bye or empty).', true), '1 starter slot needs attention.');
  assert.equal(simChecklistDetail(null), '');
});
