import assert from 'node:assert/strict';
import test from 'node:test';

import { decideOnboardingComplete, NEW_ACCOUNT_WINDOW_MS } from './onboardingGate.ts';
import { isAccountPurgeKey, userScopedKey } from './accountScope.ts';

const now = Date.parse('2026-12-26T12:00:00Z');
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();

test('a brand-new account on a phone with the old device flag still gets onboarding', () => {
  assert.equal(decideOnboardingComplete({ scoped: null, legacy: '1', accountCreatedAt: hoursAgo(0.1), now }), false);
});

test('an account that finished onboarding never sees it again', () => {
  assert.equal(decideOnboardingComplete({ scoped: '1', legacy: null, accountCreatedAt: hoursAgo(0.1), now }), true);
});

test('an older account adopts the old device flag', () => {
  assert.equal(decideOnboardingComplete({ scoped: null, legacy: '1', accountCreatedAt: hoursAgo(200), now }), true);
  assert.ok(NEW_ACCOUNT_WINDOW_MS > 0);
});

test('unknown creation time keeps the old device flag; no flags at all means onboarding', () => {
  assert.equal(decideOnboardingComplete({ scoped: null, legacy: '1', accountCreatedAt: undefined, now }), true);
  assert.equal(decideOnboardingComplete({ scoped: null, legacy: null, accountCreatedAt: hoursAgo(500), now }), false);
});

test('the per-account flag differs per user and survives sign-out purge', () => {
  const a = userScopedKey('user-a', 'fgl:onboarding-complete');
  const b = userScopedKey('user-b', 'fgl:onboarding-complete');
  assert.notEqual(a, b);
  assert.equal(isAccountPurgeKey(a as string), false);
});
