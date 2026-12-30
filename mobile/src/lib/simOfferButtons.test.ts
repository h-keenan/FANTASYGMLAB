import test from 'node:test';
import assert from 'node:assert/strict';

import { simOfferButtonState } from './simOfferButtons.ts';

test('only the tapped button spins and all are blocked while busy', () => {
  const declining = simOfferButtonState(true, 'decline', true);
  assert.deepEqual([declining.acceptLoading, declining.declineLoading], [false, true]);
  assert.deepEqual([declining.acceptDisabled, declining.counterDisabled, declining.declineDisabled], [true, true, true]);
  const accepting = simOfferButtonState(true, 'accept', true);
  assert.deepEqual([accepting.acceptLoading, accepting.declineLoading], [true, false]);
});

test('idle: nothing spins, and closed trades block Accept and Counter but not Decline', () => {
  const closed = simOfferButtonState(false, null, false);
  assert.deepEqual([closed.acceptLoading, closed.declineLoading], [false, false]);
  assert.deepEqual([closed.acceptDisabled, closed.counterDisabled, closed.declineDisabled], [true, true, false]);
});
