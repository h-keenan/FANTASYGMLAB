import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_LABEL, CONNECT_CHECKING_SLOW_MS, connectCheckingLines } from './connectChecking.ts';

test('says nothing when nothing is being looked up', () => {
  assert.deepEqual(connectCheckingLines(false, 0), []);
  assert.deepEqual(connectCheckingLines(false, 60_000), []);
});

test('shows the first line at once', () => {
  assert.deepEqual(connectCheckingLines(true, 0), [CONNECT_CHECKING_LABEL]);
});

test('adds the slow line only from the threshold on', () => {
  assert.deepEqual(connectCheckingLines(true, CONNECT_CHECKING_SLOW_MS - 1), [CONNECT_CHECKING_LABEL]);
  assert.deepEqual(connectCheckingLines(true, CONNECT_CHECKING_SLOW_MS), [CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_LABEL]);
});
