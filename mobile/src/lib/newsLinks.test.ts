// Run with: node --experimental-strip-types --test src/lib/newsLinks.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { newsRouteParams, resolveNewsTab } from './newsLinks.ts';

const league = { leagueId: 'L1', leagueName: 'My League' };

test('News defaults to My League inside a league, NFL outside', () => {
  assert.equal(resolveNewsTab(undefined, 'L1'), 'league');
  assert.equal(resolveNewsTab(undefined, null), 'nfl');
  assert.equal(resolveNewsTab('nfl', 'L1'), 'nfl');
});

test('News carries the league on both tabs', () => {
  assert.deepEqual(newsRouteParams(league), { initialTab: 'league', ...league });
  assert.deepEqual(newsRouteParams(league, 'nfl'), { initialTab: 'nfl', ...league });
  assert.deepEqual(newsRouteParams(null), { initialTab: 'nfl' });
});
