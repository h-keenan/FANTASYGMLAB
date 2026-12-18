import assert from 'node:assert/strict';
import test from 'node:test';

import { decideLaunchRoute, isStaleLeagueError, type LaunchRouteInput } from './launchRoute.ts';

const base: LaunchRouteInput = {
  signedIn: true,
  onboardingComplete: true,
  lastLeague: { leagueId: '123', leagueName: 'Dynasty Bros' },
  trialLapseUnseen: false,
  pendingPushTap: false,
  showcaseMode: false,
};

test('last league present opens its Dashboard with launch params', () => {
  assert.deepEqual(decideLaunchRoute(base), {
    name: 'Dashboard',
    params: { leagueId: '123', leagueName: 'Dynasty Bros', fromLaunch: true },
  });
});

test('no last league falls back to Home', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: null }), { name: 'Home' });
  assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: undefined }), { name: 'Home' });
});

test('malformed last league falls back to Home', () => {
  for (const bad of ['x', 5, [], {}, { leagueId: 7, leagueName: 'a' }, { leagueId: '  ', leagueName: 'a' }]) {
    assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: bad }), { name: 'Home' });
  }
});

test('missing league name gets a generic one', () => {
  const route = decideLaunchRoute({ ...base, lastLeague: { leagueId: '9' } });
  assert.deepEqual(route, { name: 'Dashboard', params: { leagueId: '9', leagueName: 'League', fromLaunch: true } });
});

test('signed out never opens a league', () => {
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
