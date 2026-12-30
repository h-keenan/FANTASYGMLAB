import assert from 'node:assert/strict';
import test from 'node:test';

import { onboardingBackTarget } from './onboardingBack.ts';

test('first run: back steps between real cards but never onto the welcome card', () => {
  assert.equal(onboardingBackTarget(3, 1), 2);
  assert.equal(onboardingBackTarget(2, 1), 1);
  assert.equal(onboardingBackTarget(1, 1), null);
});

test('replay starts at its own first slide: back stops there too', () => {
  assert.equal(onboardingBackTarget(1, 0), 0);
  assert.equal(onboardingBackTarget(0, 0), null);
});
