// Run with: node --experimental-strip-types --test src/lib/overallRatingColor.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { overallRatingColor } from './percentile.ts';
import { overallRatingBlend } from './overallRatingBands.ts';

// Anchors are the theme's own danger/premium/success (dark AND light differ).
const dark = { danger: '#FF4D4D', warning: '#f59e0b', premium: '#E8B13A', success: '#22C55E', accent: '#00D4FF' };
const light = { danger: '#D92D2D', warning: '#8f4200', premium: '#8A6508', success: '#178A43', accent: '#0077aa' };

for (const [name, c] of [['dark', dark], ['light', light]] as const) {
  test(`overallRatingColor anchors warning/premium/success (never danger) (${name})`, () => {
    const colors = c as never;
    assert.equal(overallRatingColor(0, colors).toLowerCase(), c.warning.toLowerCase());
    assert.equal(overallRatingColor(50, colors).toLowerCase(), c.premium.toLowerCase());
    assert.equal(overallRatingColor(100, colors).toLowerCase(), c.success.toLowerCase());
  });
}

test('overallRatingColor falls back to accent when unrankable', () => {
  assert.equal(overallRatingColor(null, dark as never), dark.accent);
});

test('overallRatingColor clamps out-of-range ratings', () => {
  assert.equal(overallRatingColor(150, dark as never).toLowerCase(), dark.success.toLowerCase());
});

test('overallRatingColor never returns the danger colour for any rating', () => {
  for (let r = -10; r <= 110; r += 1) {
    assert.notEqual(overallRatingColor(r, dark as never).toLowerCase(), dark.danger.toLowerCase());
  }
});

test('overallRatingColor boundary values 49 and 50', () => {
  assert.equal(overallRatingColor(50, dark as never).toLowerCase(), dark.premium.toLowerCase());
  assert.notEqual(overallRatingColor(49, dark as never).toLowerCase(), dark.premium.toLowerCase());
  assert.notEqual(overallRatingColor(49, dark as never).toLowerCase(), dark.warning.toLowerCase());
});

test('overall rating bands match the shared constants', () => {
  assert.deepEqual(overallRatingBlend(0), { rating: 0, from: 'warning', to: 'premium', toPct: 0 });
  assert.deepEqual(overallRatingBlend(49), { rating: 49, from: 'warning', to: 'premium', toPct: 98 });
  assert.deepEqual(overallRatingBlend(51), { rating: 51, from: 'premium', to: 'success', toPct: 2 });
  assert.deepEqual(overallRatingBlend(100), { rating: 100, from: 'premium', to: 'success', toPct: 100 });
});

test('percentileColor floors at warning (amber), never danger', async () => {
  const { percentileColor } = await import('./percentile.ts');
  for (const c of [dark, light]) {
    assert.equal(percentileColor(0, c as never).toLowerCase(), c.warning.toLowerCase());
    assert.equal(percentileColor(-20, c as never).toLowerCase(), c.warning.toLowerCase());
    assert.equal(percentileColor(50, c as never).toLowerCase(), c.premium.toLowerCase());
  }
  for (let p = -10; p <= 110; p += 1) {
    assert.notEqual(percentileColor(p, { ...dark, successBright: '#4ade80' } as never).toLowerCase(), dark.danger.toLowerCase());
  }
});
