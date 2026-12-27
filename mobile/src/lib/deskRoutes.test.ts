// Run with: node --experimental-strip-types --test src/lib/deskRoutes.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deskTarget } from './deskRoutes.ts';

test('each Desk route lands on an existing league screen with the league carried over', () => {
  assert.deepEqual(deskTarget('matchup', '1', 'A'), { name: 'Matchup', params: { leagueId: '1', leagueName: 'A' } });
  assert.deepEqual(deskTarget('trade_hub', '1', 'A').params, { leagueId: '1', leagueName: 'A', initialTab: 'block' });
  assert.equal(deskTarget('news', '1', 'A').name, 'Dashboard');
  assert.equal(deskTarget('home', '1', 'A').name, 'Dashboard');
});

test('a waiver target opens on its player', () => {
  assert.equal(deskTarget('waivers', '1', 'A', '4046').params.playerId, '4046');
  assert.equal('playerId' in deskTarget('waivers', '1', 'A').params, false);
});
