import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { leaveOnboarding, onboardingExitAction } from './onboardingExit.ts';

const read = (p: string): string => readFileSync(p, { encoding: 'utf8' });

function fakeNav(canGoBack: boolean) {
  const calls: string[] = [];
  return {
    calls,
    nav: {
      canGoBack: () => canGoBack,
      goBack: () => void calls.push('goBack'),
      reset: (s: { routes: { name: string }[] }) => void calls.push(`reset:${s.routes[0].name}`),
    },
  };
}

test('first run Skip and Done with nothing to go back to land on The Desk and flip the flag', () => {
  for (const label of ['skip', 'done']) {
    const { nav, calls } = fakeNav(false);
    const done: string[] = [];
    const action = leaveOnboarding(nav, { isReplay: false, complete: () => done.push(label) });
    assert.equal(action, 'reset_home');
    assert.deepEqual(calls, ['reset:Desk']);
    assert.deepEqual(done, [label]);
  }
});

test('first run never uses goBack, even when the stack reports it can go back', () => {
  assert.equal(onboardingExitAction({ isReplay: false, canGoBack: true }), 'reset_home');
});

test('replay returns to where it was opened, else lands on The Desk', () => {
  assert.equal(onboardingExitAction({ isReplay: true, canGoBack: true }), 'go_back');
  assert.equal(onboardingExitAction({ isReplay: true, canGoBack: false }), 'reset_home');
});

test('guard: Onboarding and Paywall exits all go through leaveOnboarding (no silent flag-only exits)', () => {
  const onboarding = read('src/screens/OnboardingScreen.tsx');
  const paywall = read('src/screens/PaywallScreen.tsx');
  assert.match(onboarding, /leaveOnboarding\(navigation/);
  assert.doesNotMatch(onboarding, /if \(navigation\.canGoBack\(\)\) navigation\.goBack\(\)/);
  assert.match(paywall, /leaveOnboarding\(navigation/);
});
