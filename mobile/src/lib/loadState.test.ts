import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LOAD_LOADING, loadData, loadFailed, loadReset, loadRetrying, loadSucceeded } from './loadState.ts';

test('a failed first load is an error, with nothing to show', () => {
  assert.deepEqual(loadFailed(LOAD_LOADING, 'x'), { status: 'error', message: 'x' });
});

test('a failed refresh keeps the data on screen and flags it', () => {
  const ready = loadSucceeded({ rows: 3 });
  const failed = loadFailed(ready, 'x');
  assert.equal(failed.status, 'ready');
  assert.deepEqual(loadData(failed), { rows: 3 });
  assert.equal(failed.status === 'ready' && failed.refreshFailed, true);
});

test('retry hides the strip but keeps the data; success clears the failure', () => {
  const failed = loadFailed(loadSucceeded(1), 'x');
  const retrying = loadRetrying(failed);
  assert.equal(retrying.status === 'ready' && retrying.refreshFailed, false);
  assert.equal(loadData(retrying), 1);
  assert.equal(loadFailed(retrying, 'x').status, 'ready');
  const ok = loadSucceeded(2);
  assert.equal(ok.status === 'ready' && ok.refreshFailed, false);
});

test('retry from an error goes back to loading', () => {
  assert.deepEqual(loadRetrying(loadFailed(LOAD_LOADING, 'x')), { status: 'loading' });
});

test('a changed subject never shows the previous rows', () => {
  assert.equal(loadData(loadReset()), null);
  assert.deepEqual(loadFailed(loadReset(), 'x').status, 'error');
});
