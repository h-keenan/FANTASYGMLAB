import assert from 'node:assert/strict';
import test from 'node:test';

import { decideLaunchRoute, isStaleLeagueError, type LaunchRouteInput } from './launchRoute.ts';

const base: LaunchRouteInput = {
  signedIn: true,
  onboardingComplete: true,
  trialLapseUnseen: false,
  pendingPushTap: false,
  showcaseMode: false,
};

test('a signed-in, onboarded person opens on The Desk, with or without a last league', () => {
  assert.deepEqual(decideLaunchRoute(base), { name: 'Desk' });
});

test('signed out never opens the Desk', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, signedIn: false }), { name: 'Home' });
});

test('onboarding not done keeps the onboarding gate first', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, onboardingComplete: false }), { name: 'Onboarding' });
  assert.deepEqual(decideLaunchRoute({ ...base, onboardingComplete: null }), { name: 'Home' });
});

test('an unseen trial-lapse page goes through Home first', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, trialLapseUnseen: true }), { name: 'Home' });
});

test('a pending push tap wins over the default', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, pendingPushTap: true }), { name: 'Home' });
});

test('showcase mode keeps Home', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, showcaseMode: true }), { name: 'Home' });
});

test('stale league errors', () => {
  assert.equal(isStaleLeagueError({ status: 404 }), true);
  assert.equal(isStaleLeagueError({ status: 403 }), true);
  assert.equal(isStaleLeagueError({ status: 500 }), false);
  assert.equal(isStaleLeagueError(new Error('x')), false);
  assert.equal(isStaleLeagueError(null), false);
});
