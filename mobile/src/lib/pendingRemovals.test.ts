// Run with: node --experimental-strip-types --test src/lib/pendingRemovals.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { createPendingRemovals } from './pendingRemovals.ts';

test('a pending removal hides the row from any read', () => {
  const r = createPendingRemovals();
  const start = r.mark();
  r.remove('a');
  assert.equal(r.isHidden('a', start), true);
  assert.equal(r.isHidden('a', r.mark()), true);
  assert.equal(r.isHidden('b', start), false);
});

test('a read that started before the commit stays hidden after it; one that started after is trusted', () => {
  const r = createPendingRemovals();
  const early = r.mark();
  r.remove('a');
  r.committed('a');
  assert.equal(r.isHidden('a', early), true, 'the in-flight read describes the world before the removal');
  assert.equal(r.isHidden('a', r.mark()), false, 'a later read already reflects the server');
});

test('an undone or failed removal shows the row again', () => {
  const r = createPendingRemovals();
  const start = r.mark();
  r.remove('a');
  r.restore('a');
  assert.equal(r.isHidden('a', start), false);
});

test('removing the same row again after a commit hides it again', () => {
  const r = createPendingRemovals();
  r.remove('a');
  r.committed('a');
  r.remove('a');
  assert.equal(r.isHidden('a', r.mark()), true);
});
