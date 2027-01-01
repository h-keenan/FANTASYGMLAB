import assert from 'node:assert/strict';
import test from 'node:test';

import { FAILED_READS_BEFORE_PLANS, buyCheckResult, paywallBuyState } from './paywallPlan.ts';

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

test('at Buy: a known Free plan buys, a known Pro plan never buys, a guest is not held', () => {
  assert.equal(buyCheckResult({ isGuest: false, read: 'known', isPro: false, failedReads: 0 }), 'buy');
  assert.equal(buyCheckResult({ isGuest: false, read: 'known', isPro: true, failedReads: 0 }), 'already_pro');
  assert.equal(buyCheckResult({ isGuest: true, read: 'failed', isPro: false, failedReads: 0 }), 'buy');
});

test('at Buy: a failed check asks again once, and never traps a Free person after two failed reads (same rule as before)', () => {
  assert.equal(buyCheckResult({ isGuest: false, read: 'failed', isPro: false, failedReads: 1 }), 'ask_again');
  assert.equal(buyCheckResult({ isGuest: false, read: 'failed', isPro: false, failedReads: FAILED_READS_BEFORE_PLANS }), 'buy');
});

test('a purchase never starts for an unread plan before the second failed read: no more ways to pay twice than the old gate', () => {
  for (let failedReads = 0; failedReads < 6; failedReads += 1) {
    const oldGateAllowsBuy = paywallBuyState({ isGuest: false, read: 'failed', failedReads }) === 'plans_unconfirmed';
    const newGateAllowsBuy = buyCheckResult({ isGuest: false, read: 'failed', isPro: false, failedReads }) === 'buy';
    assert.equal(newGateAllowsBuy, oldGateAllowsBuy);
  }
});
