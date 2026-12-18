import test from 'node:test';
import assert from 'node:assert/strict';

import { setCurrentAuthScopeUserId } from './authScope.ts';
import { queryKeys } from './queryKeys.ts';
import { PERSISTED_QUERY_CACHE_VERSION, shouldPersistQuery } from './persistFilter.ts';

const ok = { status: 'success' };

test('persists the Today-critical keys for a signed-in user', () => {
  setCurrentAuthScopeUserId('u1');
  for (const queryKey of [
    queryKeys.dashboard('L1'),
    queryKeys.teamRankings('L1'),
    queryKeys.matchup('L1'),
    queryKeys.seasonSim('L1'),
    queryKeys.mePlan(),
  ]) {
    assert.equal(shouldPersistQuery({ queryKey, state: ok }), true, JSON.stringify(queryKey));
  }
  setCurrentAuthScopeUserId(null);
});

test('excludes large / rarely-needed queries', () => {
  setCurrentAuthScopeUserId('u1');
  for (const queryKey of [
    queryKeys.myTeam('L1'),
    queryKeys.leagueRankings('L1'),
    queryKeys.leagueRosters('L1'),
    queryKeys.waivers('L1'),
    queryKeys.recap('L1'),
    queryKeys.portfolio(),
    queryKeys.playerQuickView('p1'),
    queryKeys.founderAnalytics('30d'),
  ]) {
    assert.equal(shouldPersistQuery({ queryKey, state: ok }), false, JSON.stringify(queryKey));
  }
  setCurrentAuthScopeUserId(null);
});

test('excludes loading and error state even for allowed keys', () => {
  setCurrentAuthScopeUserId('u1');
  for (const status of ['pending', 'error']) {
    assert.equal(shouldPersistQuery({ queryKey: queryKeys.dashboard('L1'), state: { status } }), false);
  }
  setCurrentAuthScopeUserId(null);
});

test('excludes the anonymous scope and non-user-rooted keys', () => {
  setCurrentAuthScopeUserId(null);
  assert.equal(shouldPersistQuery({ queryKey: queryKeys.dashboard('L1'), state: ok }), false);
  assert.equal(shouldPersistQuery({ queryKey: ['league', 'L1', 'dashboard'], state: ok }), false);
});

test('persisted keys stay per-user: two users produce different persisted keys', () => {
  setCurrentAuthScopeUserId('a');
  const a = queryKeys.dashboard('L1');
  setCurrentAuthScopeUserId('b');
  const b = queryKeys.dashboard('L1');
  assert.notDeepEqual(a, b);
  assert.equal(shouldPersistQuery({ queryKey: a, state: ok }), true);
  assert.equal(shouldPersistQuery({ queryKey: b, state: ok }), true);
  setCurrentAuthScopeUserId(null);
});

test('cache version was bumped past the unfiltered-blob version', () => {
  assert.ok(Number(PERSISTED_QUERY_CACHE_VERSION) > 2);
});
