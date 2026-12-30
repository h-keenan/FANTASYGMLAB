import assert from 'node:assert/strict';
import { test } from 'node:test';

import { progressiveNext, progressiveShown } from './progressiveRows.ts';

test('rows that arrive after the list was empty still show their first rows at once', () => {
  assert.equal(progressiveShown(0, 8, 30), 8);
  assert.equal(progressiveShown(0, 8, 5), 5);
  assert.equal(progressiveShown(16, 8, 30), 16);
});

test('each step adds rows and stops at the total', () => {
  assert.equal(progressiveNext(0, 8, 8, 30), 16);
  assert.equal(progressiveNext(16, 8, 8, 30), 24);
  assert.equal(progressiveNext(28, 8, 8, 30), 30);
});
