import assert from 'node:assert/strict';
import { test } from 'node:test';

import { manageSubscriptionPlace, planCtaLabel, plansTitle, renewsPhrase, termsLine, trialFor, trialLengthPhrase } from './onboardingPlans.ts';

const withTrial = { introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 7 } };

test('a trial is named only when the store reports one this user can have', () => {
  assert.equal(trialFor(withTrial, 'eligible', 'ios')?.lengthLabel, '7-day');
  assert.equal(trialFor(withTrial, 'unknown', 'ios'), null);
  assert.equal(trialFor(withTrial, 'ineligible', 'android'), null);
  assert.equal(trialFor(null, 'eligible', 'ios'), null);
  assert.equal(trialFor({ introPrice: { price: 0.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }, 'eligible', 'ios'), null);
});

test('the length comes from the store value, whatever it is', () => {
  assert.equal(trialLengthPhrase('7-day'), '7 days');
  assert.equal(trialLengthPhrase('1-month'), '1 month');
  assert.equal(trialLengthPhrase('3-day'), '3 days');
  assert.equal(plansTitle({ lengthLabel: '14-day' }, 'Pick your plan'), 'Try Pro free for 14 days');
  assert.equal(plansTitle(null, 'Pick your plan'), 'Pick your plan');
});

test('button label: trial wording only with a trial', () => {
  assert.equal(planCtaLabel({ lengthLabel: '7-day' }), 'Start 7-day free trial');
  assert.equal(planCtaLabel(null), 'Subscribe to Pro');
});

test('terms line shows price, renewal and where to cancel, with and without a trial', () => {
  assert.equal(
    termsLine({ priceString: '$19.99', priceSuffix: '/yr', trial: { lengthLabel: '7-day' }, platform: 'ios' }),
    'Free for 7 days, then $19.99/yr. Renews every year until you cancel. Cancel anytime in your Apple ID settings.',
  );
  assert.equal(
    termsLine({ priceString: '$3.99', priceSuffix: '/mo', trial: null, platform: 'android' }),
    '$3.99/mo. Renews every month until you cancel. Cancel anytime in Google Play.',
  );
  assert.equal(renewsPhrase('/x'), '');
  assert.equal(manageSubscriptionPlace('android'), 'Google Play');
});

test('no em-dash in the copy', () => {
  const all = [termsLine({ priceString: '$1', priceSuffix: '/yr', trial: { lengthLabel: '7-day' }, platform: 'ios' }), plansTitle({ lengthLabel: '7-day' }, 'x'), planCtaLabel(null)].join(' ');
  assert.ok(!all.includes('—'));
});
