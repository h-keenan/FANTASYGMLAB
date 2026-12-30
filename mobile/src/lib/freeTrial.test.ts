import { test } from 'node:test';
import assert from 'node:assert/strict';

import { freeTrialFor, freeTrialForUser, thenPriceLine, trialCtaLabel, trialEndLabel } from './freeTrial.ts';

test('App Store free intro offer resolves to its length', () => {
  assert.deepEqual(
    freeTrialFor({ introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 7 } }),
    { lengthLabel: '7-day' },
  );
});

test('a paid intro price is not a free trial', () => {
  assert.equal(freeTrialFor({ introPrice: { price: 0.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }), null);
});

test('Google Play free phase resolves when introPrice is null', () => {
  assert.deepEqual(
    freeTrialFor({ introPrice: null, defaultOption: { freePhase: { billingPeriod: { unit: 'WEEK', value: 1 } } } }),
    { lengthLabel: '1-week' },
  );
});

test('no trial data, unknown units, and missing product all resolve null', () => {
  assert.equal(freeTrialFor({ introPrice: null, defaultOption: null }), null);
  assert.equal(freeTrialFor({ introPrice: { price: 0, periodUnit: 'UNKNOWN', periodNumberOfUnits: 7 } }), null);
  assert.equal(freeTrialFor(null), null);
});

const IOS_TRIAL = { introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3 } };
const PLAY_TRIAL = { introPrice: null, defaultOption: { freePhase: { billingPeriod: { unit: 'DAY', value: 3 } } } };

test('iOS shows the trial only when RevenueCat reports the user eligible', () => {
  assert.deepEqual(freeTrialForUser(IOS_TRIAL, 'eligible', 'ios'), { lengthLabel: '3-day' });
  assert.equal(freeTrialForUser(IOS_TRIAL, 'ineligible', 'ios'), null);
  assert.equal(freeTrialForUser(IOS_TRIAL, 'unknown', 'ios'), null);
  assert.equal(freeTrialForUser(IOS_TRIAL, undefined, 'ios'), null);
});

test('Android trusts the eligible free phase unless explicitly ineligible', () => {
  assert.deepEqual(freeTrialForUser(PLAY_TRIAL, 'unknown', 'android'), { lengthLabel: '3-day' });
  assert.deepEqual(freeTrialForUser(PLAY_TRIAL, undefined, 'android'), { lengthLabel: '3-day' });
  assert.equal(freeTrialForUser(PLAY_TRIAL, 'ineligible', 'android'), null);
});

test('no trial for a product without a free intro offer, whatever eligibility says', () => {
  assert.equal(freeTrialForUser({ introPrice: null, defaultOption: null }, 'eligible', 'ios'), null);
});

test('CTA and price line copy', () => {
  assert.equal(trialCtaLabel({ lengthLabel: '3-day' }), 'Start 3-day free trial');
  assert.equal(thenPriceLine('$19.99', '/yr'), 'Then $19.99/yr. Cancel anytime.');
});

test('trialEndLabel shows only a future end', () => {
  const now = new Date('2026-10-22T12:00:00Z');
  assert.equal(trialEndLabel('2026-10-25T12:00:00Z', now), 'Trial ends Oct 25');
  assert.equal(trialEndLabel('2026-10-20T12:00:00Z', now), '');
  assert.equal(trialEndLabel(null, now), '');
});

import { resolveEligibility, trialOfferLine, trialStatusFor, trialStatusNote } from './freeTrial.ts';

test('a brand-new Apple ID sees the trial with its length and the price after it', () => {
  const status = trialStatusFor(IOS_TRIAL, 'eligible', 'ios');
  assert.equal(status.kind, 'offer');
  if (status.kind === 'offer') assert.equal(trialOfferLine(status.trial, '$19.99', '/yr'), '3 days free, then $19.99/yr');
  const week = trialStatusFor({ introPrice: { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1 } }, 'eligible', 'ios');
  if (week.kind === 'offer') assert.equal(trialOfferLine(week.trial, '$4.99', '/mo'), '1 week free, then $4.99/mo');
});

test('used trial: the plain "already used" line, per store account', () => {
  assert.deepEqual(trialStatusFor(IOS_TRIAL, 'ineligible', 'ios'), { kind: 'used' });
  assert.equal(trialStatusNote({ kind: 'used' }, 'ios'), "You've already used the free trial on this Apple ID.");
  assert.equal(trialStatusNote({ kind: 'used' }, 'android'), "You've already used the free trial on this Google account.");
});

test('no intro offer on the product is not "used" and says nothing', () => {
  assert.deepEqual(trialStatusFor(IOS_TRIAL, 'no_offer', 'ios'), { kind: 'none' });
  assert.deepEqual(trialStatusFor({ introPrice: null }, 'eligible', 'ios'), { kind: 'none' });
  assert.equal(trialStatusNote({ kind: 'none' }, 'ios'), '');
});

test('unknown never promises a trial and points at the App Store', () => {
  assert.equal(freeTrialForUser(IOS_TRIAL, 'unknown', 'ios'), null);
  assert.deepEqual(trialStatusFor(IOS_TRIAL, 'unknown', 'ios'), { kind: 'check' });
  assert.deepEqual(trialStatusFor(IOS_TRIAL, undefined, 'ios'), { kind: 'check' });
  assert.equal(trialStatusNote({ kind: 'check' }, 'ios'), 'The App Store will show if a free trial applies when you subscribe.');
  assert.equal(freeTrialForUser(IOS_TRIAL, 'no_offer', 'ios'), null);
});

test('eligibility: unknown is asked again once, a definite answer is kept, a failed read is retried', async () => {
  const wait = async () => {};
  let reads = 0;
  const out = await resolveEligibility(async () => {
    reads += 1;
    return reads === 1 ? { a: 'unknown', b: 'ineligible' } : { a: 'eligible', b: 'unknown' };
  }, wait);
  assert.equal(reads, 2);
  assert.deepEqual(out, { a: 'eligible', b: 'ineligible' });
  let once = 0;
  await resolveEligibility(async () => { once += 1; return { a: 'eligible' }; }, wait);
  assert.equal(once, 1);
  let failing = 0;
  const recovered = await resolveEligibility(async () => { failing += 1; if (failing === 1) throw new Error('x'); return { a: 'eligible' }; }, wait);
  assert.deepEqual(recovered, { a: 'eligible' });
});
