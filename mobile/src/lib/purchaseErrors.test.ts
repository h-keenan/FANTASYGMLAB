import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { PURCHASE_ERROR_CODES, PURCHASE_MESSAGES, isPurchaseCancel, isPurchasePending, purchaseErrorMessage } from './purchaseErrors.ts';

// The codes are checked against the installed RevenueCat package, so an SDK upgrade that renumbers them fails here.
const { PURCHASES_ERROR_CODE: C } = createRequire(import.meta.url)('@revenuecat/purchases-typescript-internal');

test('our codes are the installed SDK codes', () => {
  assert.equal(PURCHASE_ERROR_CODES.cancelled, C.PURCHASE_CANCELLED_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.storeProblem, C.STORE_PROBLEM_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.notAllowed, C.PURCHASE_NOT_ALLOWED_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.invalid, C.PURCHASE_INVALID_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.productNotAvailable, C.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.alreadyPurchased, C.PRODUCT_ALREADY_PURCHASED_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.network, C.NETWORK_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.pending, C.PAYMENT_PENDING_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.productRequestTimedOut, C.PRODUCT_REQUEST_TIMED_OUT_ERROR);
  assert.equal(PURCHASE_ERROR_CODES.offline, C.OFFLINE_CONNECTION_ERROR);
});

test('each result is said in plain words', () => {
  assert.equal(purchaseErrorMessage(C.PAYMENT_PENDING_ERROR), PURCHASE_MESSAGES.pending);
  assert.equal(purchaseErrorMessage(C.PURCHASE_INVALID_ERROR), PURCHASE_MESSAGES.declined);
  assert.equal(purchaseErrorMessage(C.PURCHASE_NOT_ALLOWED_ERROR), PURCHASE_MESSAGES.notAllowed);
  assert.equal(purchaseErrorMessage(C.STORE_PROBLEM_ERROR), PURCHASE_MESSAGES.storeProblem);
  assert.equal(purchaseErrorMessage(C.NETWORK_ERROR), PURCHASE_MESSAGES.noConnection);
  assert.equal(purchaseErrorMessage(C.OFFLINE_CONNECTION_ERROR), PURCHASE_MESSAGES.noConnection);
  assert.equal(purchaseErrorMessage(C.PRODUCT_ALREADY_PURCHASED_ERROR), PURCHASE_MESSAGES.alreadyPurchased);
  assert.equal(purchaseErrorMessage(C.UNKNOWN_ERROR), PURCHASE_MESSAGES.other);
  assert.equal(purchaseErrorMessage(undefined), PURCHASE_MESSAGES.other);
});

test('cancel is silent and pending is not a failure', () => {
  assert.equal(isPurchaseCancel(C.PURCHASE_CANCELLED_ERROR), true);
  assert.equal(isPurchaseCancel(C.PAYMENT_PENDING_ERROR), false);
  assert.equal(isPurchasePending(C.PAYMENT_PENDING_ERROR), true);
  assert.equal(isPurchasePending(C.PURCHASE_CANCELLED_ERROR), false);
});

test('copy has no em-dash, no emoji, no Retry', () => {
  for (const text of Object.values(PURCHASE_MESSAGES)) {
    assert.ok(!text.includes(String.fromCharCode(0x2014)));
    assert.ok(!/retry/i.test(text));
    assert.ok(!/\p{Extended_Pictographic}/u.test(text));
  }
});
