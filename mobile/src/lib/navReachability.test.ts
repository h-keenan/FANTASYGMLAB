import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { placeBarTabs } from './headerPlace.ts';
import { resolveLegacyRedirect } from './homeRedirects.ts';
import { navSheetGroups } from './navSheet.ts';
import { ROOT_ONLY_PAGES } from '../navigation/routeTable.ts';

// The navigation reorganisation moved things; nothing reachable may become unreachable. Rows of the app's one menu sheet, the bar, and
// the old routes that now redirect.
const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', rel), 'utf8');

test('every menu row the app had is still in the sheet (Play is gone on purpose: it redirects to the Fantasy Sim home)', () => {
  const orb = read('components/GmOrb.tsx');
  for (const label of ['Moves', 'NFL games', 'Your players', 'Features', 'First league guide', 'Pro', 'Account']) assert.match(orb, new RegExp(`label: '${label}'`), label);
  for (const route of ["'Moves'", "'NflGames'", "'YourPlayers'", "'Features'", "'FirstLeagueGuide'", "'Paywall'", "'More'"]) assert.ok(orb.includes(`route: ${route}`), route);
  assert.doesNotMatch(orb, /label: 'Play'/);
  const groups = navSheetGroups<string>({ leagueName: 'L', core: ['a'], tools: ['b'], general: ['c'], start: ['d'], account: ['e'] });
  assert.deepEqual(groups.map((g) => g.title), ['L', 'GM Tools', 'General', 'Getting started', 'Account']);
});

test('the old routes still open: Play redirects to the Fantasy Sim home, the new games list is registered', () => {
  assert.deepEqual(resolveLegacyRedirect('Play', { leagueId: 'L', leagueName: 'L' }), { name: 'GmGame', params: {} });
  for (const name of ['Play', 'NflGames', 'Moves', 'Community', 'FantasySim', 'FirstLeagueGuide', 'Features', 'YourPlayers']) {
    const known = (ROOT_ONLY_PAGES as readonly string[]).includes(name) || read('navigation/routeTable.ts').includes(`'${name}'`);
    assert.ok(known, name);
  }
});

test('the bar and the Draft page', () => {
  assert.deepEqual(placeBarTabs({ kind: 'all' }).map((t) => t.label), ['Leagues', 'Moves', 'News', 'More']);
  const draft = read('screens/DraftCenterScreen.tsx');
  assert.doesNotMatch(draft, /key: 'prospects'/);
  assert.match(draft, /navigate\('Players', \{ leagueId, leagueName, tab: 'prospects' \}\)/);
  // An old link to Draft > Prospects (or Scouting) is forwarded to Players > Prospects.
  assert.match(draft, /asked === 'prospects' \|\| asked === 'scouting'/);
});
