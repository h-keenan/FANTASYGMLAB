import test from 'node:test';
import assert from 'node:assert/strict';
import { todayQueryGates } from './todayQueryGates.ts';

test('hero reads are enabled at mount, before the gate opens', () => {
  assert.deepEqual(todayQueryGates(false, false), { hero: true, belowFold: false });
});

test('below-the-fold reads open with the gate', () => {
  assert.deepEqual(todayQueryGates(false, true), { hero: true, belowFold: true });
});

test('nothing runs while the persisted cache restores', () => {
  assert.deepEqual(todayQueryGates(true, true), { hero: false, belowFold: false });
});
