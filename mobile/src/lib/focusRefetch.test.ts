import test from 'node:test';
import assert from 'node:assert/strict';

import { shouldRefetchOnFocus } from './focusRefetch.ts';

const S = 30_000;
const base = { status: 'success' as const, dataUpdatedAt: 1_000_000, isInvalidated: false };

test('fresh data is not refetched', () => {
  assert.equal(shouldRefetchOnFocus(base, 1_010_000, S), false);
});
test('stale data is refetched at and after staleTime', () => {
  assert.equal(shouldRefetchOnFocus(base, 1_030_000, S), true);
  assert.equal(shouldRefetchOnFocus(base, 1_100_000, S), true);
});
test('explicitly invalidated fresh data is refetched (e.g. after a roster edit)', () => {
  assert.equal(shouldRefetchOnFocus({ ...base, isInvalidated: true }, 1_001_000, S), true);
});
test('errored query is retried; pending/unknown is left to the mount fetch', () => {
  assert.equal(shouldRefetchOnFocus({ ...base, status: 'error' }, 1_001_000, S), true);
  assert.equal(shouldRefetchOnFocus({ ...base, status: 'pending' }, 9_999_999, S), false);
  assert.equal(shouldRefetchOnFocus(undefined, 9_999_999, S), false);
});
