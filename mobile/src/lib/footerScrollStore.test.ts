// Run with: node --experimental-strip-types --test src/lib/footerScrollStore.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { footerScrollStore, isVerticalScroll } from './footerScrollStore.ts';

test('hides after a real run down, returns on a run up, always shown near the top', () => {
  footerScrollStore.reset();
  let calls = 0;
  const off = footerScrollStore.subscribe(() => (calls += 1));
  for (let y = 0; y <= 300; y += 10) footerScrollStore.report(y);
  assert.equal(footerScrollStore.get(), true);
  for (let y = 300; y >= 200; y -= 10) footerScrollStore.report(y);
  assert.equal(footerScrollStore.get(), false);
  for (let y = 200; y <= 400; y += 10) footerScrollStore.report(y);
  assert.equal(footerScrollStore.get(), true);
  footerScrollStore.report(10);
  assert.equal(footerScrollStore.get(), false);
  assert.ok(calls >= 4);
  off();
});

test('a small jitter never toggles it and a new page resets it', () => {
  footerScrollStore.reset();
  for (let y = 0; y <= 100; y += 10) footerScrollStore.report(y);
  for (let y = 100; y >= 80; y -= 5) footerScrollStore.report(y);
  assert.equal(footerScrollStore.get(), false);
  footerScrollStore.report(84);
  footerScrollStore.report(81);
  footerScrollStore.report(85);
  assert.equal(footerScrollStore.get(), false);
  for (let y = 100; y <= 400; y += 20) footerScrollStore.report(y);
  assert.equal(footerScrollStore.get(), true);
  footerScrollStore.reset();
  assert.equal(footerScrollStore.get(), false);
});

test('a horizontal carousel is not a vertical scroll', () => {
  assert.equal(isVerticalScroll({ contentSize: { width: 900, height: 80 }, layoutMeasurement: { width: 390, height: 80 } }), false);
  assert.equal(isVerticalScroll({ contentSize: { width: 390, height: 2000 }, layoutMeasurement: { width: 390, height: 700 } }), true);
});
