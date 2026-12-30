// Run with: node --experimental-strip-types --test src/lib/simShowMore.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { simShowMoreStep } from './simGame.ts';

const base = { loaded: 40, remaining: 0, page: 1, total: 200, busy: false };

test('a tap while a page is loading does nothing, so it is never replaced by the next one', () => {
  assert.deepEqual(simShowMoreStep({ ...base, page: 2, busy: true }), { reveal: false, page: null, retry: false });
});

test('rows already loaded are revealed before any server page is asked for', () => {
  assert.deepEqual(simShowMoreStep({ ...base, remaining: 10 }), { reveal: true, page: null, retry: false });
});

test('the next page comes from what has landed', () => {
  assert.equal(simShowMoreStep(base).page, 2);
  assert.equal(simShowMoreStep({ ...base, loaded: 80, page: 2 }).page, 3);
});

test('a failed page is asked for again, not skipped', () => {
  // Page 2 was requested (page is 2) but only page 1 landed: the same page again.
  assert.deepEqual(simShowMoreStep({ ...base, page: 2 }), { reveal: true, page: null, retry: true });
});

test('duplicates dropped from a page do not skip a page', () => {
  assert.equal(simShowMoreStep({ ...base, loaded: 75, page: 2 }).page, 3);
});

test('no page past the last one is asked for', () => {
  assert.deepEqual(simShowMoreStep({ ...base, loaded: 80, page: 2, total: 80 }), { reveal: true, page: null, retry: false });
});
