// Run with: node --experimental-strip-types --test src/lib/milestoneAnalytics.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { checkoutIntervalOf, createMilestoneAnalytics, STORE_CHECKOUT_SURFACE } from './milestoneAnalyticsCore.ts';
import { sanitizeProps } from './analyticsCore.ts';

function make() {
  const calls: Array<{ event: string; props?: Record<string, unknown> }> = [];
  return { m: createMilestoneAnalytics((event, props) => calls.push({ event, props })), calls };
}

test('account milestones use web event names and props', () => {
  const { m, calls } = make();
  m.trackSignupStarted();
  m.trackLoginCompleted();
  assert.deepEqual(calls, [
    { event: 'signup_started', props: { signup_method: 'email' } },
    { event: 'login_completed', props: undefined },
  ]);
});

test('premium_viewed carries the current tier like web', () => {
  const { m, calls } = make();
  m.trackPremiumViewed('free');
  assert.deepEqual(calls, [{ event: 'premium_viewed', props: { tier: 'free' } }]);
});

test('checkout funnel events share web names, tier+interval, and a store surface marker', () => {
  const { m, calls } = make();
  m.trackPremiumCtaClicked('annual');
  m.trackCheckoutStarted('annual');
  m.trackCheckoutCompleted('monthly');
  m.trackCheckoutCancelled('monthly');
  assert.deepEqual(
    calls.map((c) => c.event),
    ['premium_cta_clicked', 'checkout_started', 'checkout_completed', 'premium_checkout_cancelled'],
  );
  for (const c of calls) assert.equal(c.props?.source_surface, STORE_CHECKOUT_SURFACE);
  assert.deepEqual(calls[0].props, { tier: 'pro', interval: 'annual', source_surface: 'store_purchase' });
});

test('every milestone prop survives the privacy allowlist unchanged (nothing is silently stripped)', () => {
  const { m, calls } = make();
  m.trackSignupStarted();
  m.trackPremiumViewed('pro');
  m.trackPremiumCtaClicked('monthly');
  m.trackCheckoutStarted('annual');
  m.trackCheckoutCompleted('annual');
  m.trackCheckoutCancelled('annual');
  for (const c of calls) {
    if (!c.props) continue;
    assert.deepEqual(sanitizeProps(c.props), c.props, c.event);
  }
});

test('interval maps RevenueCat package types to the web tokens', () => {
  assert.equal(checkoutIntervalOf('ANNUAL'), 'annual');
  assert.equal(checkoutIntervalOf('CUSTOM', 'annual'), 'annual');
  assert.equal(checkoutIntervalOf('MONTHLY'), 'monthly');
  assert.equal(checkoutIntervalOf('CUSTOM', 'weekly'), 'unspecified');
  assert.equal(checkoutIntervalOf(undefined), 'unspecified');
});
