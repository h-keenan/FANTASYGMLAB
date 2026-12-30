import assert from 'node:assert/strict';
import test from 'node:test';

import { FAILED_READS_BEFORE_PLANS, paywallBuyState } from './paywallPlan.ts';

test('no buy button while the plan is unknown, a known plan or a guest shows the plans', () => {
  assert.equal(paywallBuyState({ isGuest: false, read: 'pending', failedReads: 0 }), 'wait');
  assert.equal(paywallBuyState({ isGuest: false, read: 'known', failedReads: 0 }), 'plans');
  assert.equal(paywallBuyState({ isGuest: true, read: 'failed', failedReads: 5 }), 'plans');
  assert.equal(paywallBuyState({ isGuest: true, read: 'pending', failedReads: 0 }), 'plans');
});

test('a failed plan read asks to try again, and a read that keeps failing never traps a Free person', () => {
  assert.equal(paywallBuyState({ isGuest: false, read: 'failed', failedReads: 1 }), 'retry');
  assert.equal(paywallBuyState({ isGuest: false, read: 'failed', failedReads: FAILED_READS_BEFORE_PLANS }), 'plans_unconfirmed');
  assert.equal(paywallBuyState({ isGuest: false, read: 'failed', failedReads: 9 }), 'plans_unconfirmed');
});
