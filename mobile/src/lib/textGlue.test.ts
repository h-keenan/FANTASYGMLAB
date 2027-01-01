import assert from 'node:assert/strict';
import test from 'node:test';

import { glueFacts } from './textGlue.ts';

test('glueFacts keeps short facts whole and cuts only at the separator', () => {
  assert.deepEqual(glueFacts('Rank 2 · W3 · 700.0 PF · 650.5 PA').split(' · '), ['Rank\u00a02', 'W3', '700.0\u00a0PF', '650.5\u00a0PA']);
});
test('glueFacts leaves hyphens alone unless asked', () => {
  assert.equal(glueFacts('Owner 1 · 7-1'), 'Owner\u00a01 · 7-1');
});
test('glueFacts joins a record hyphens', () => {
  assert.equal(glueFacts('Owner 1 · 7-1', true), 'Owner\u00a01 · 7-\u20601');
});
test('glueFacts leaves a long piece able to wrap', () => {
  const long = 'A very long owner name that is long';
  assert.ok(glueFacts(`${long} · 7-1`).startsWith(long));
});
