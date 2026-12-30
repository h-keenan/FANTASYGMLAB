import test from 'node:test';
import assert from 'node:assert/strict';

import { setupBarStacks } from './setupBarLayout.ts';

test('the setup bar keeps one row at normal widths and text sizes', () => {
  assert.equal(setupBarStacks(375, 1), false);
  assert.equal(setupBarStacks(430, 1.1), false);
});

test('the setup bar stacks at 320pt or with 1.25x text', () => {
  assert.equal(setupBarStacks(320, 1), true);
  assert.equal(setupBarStacks(390, 1.25), true);
});
