import assert from 'node:assert/strict';
import test from 'node:test';

import { decideLaunchRoute, isStaleLeagueError, type LaunchRouteInput } from './launchRoute.ts';

const LEAGUE = { leagueId: '123', leagueName: 'Sunday Regulars' };
const base: LaunchRouteInput = {
  signedIn: true,
  onboardingComplete: true,
  lastLeague: LEAGUE,
  trialLapseUnseen: false,
  pendingPushTap: false,
  showcaseMode: false,
};

test('a returning user opens Today of the last league', () => {
  assert.deepEqual(decideLaunchRoute(base), { name: 'Dashboard', params: { ...LEAGUE, fromLaunch: true } });
});

test('no stored league opens Leagues (it jumps into the default league, or shows connect / sample / practice)', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: null }), { name: 'Home' });
  assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: { leagueId: '  ' } }), { name: 'Home' });
  assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: 'junk' }), { name: 'Home' });
});

test('a stored league with no name still opens, as "League"', () => {
  assert.deepEqual(decideLaunchRoute({ ...base, lastLeague: { leagueId: '9' } }), { name: 'Dashboard', params: { leagueId: '9', leagueName: 'League', fromLaunch: true } });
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
