// Run with: node --experimental-strip-types --test src/lib/navSheet.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { NAV_SHEET_NO_LEAGUE_NOTE, navSheetGroups, navSheetNoLeagueNote, navSheetNoMatch, navSheetSearchCopy } from './navSheet.ts';

const rows = (...n: string[]) => n.map((label) => ({ label }));

test('groups: league name, GM Tools, General, Account inside a league', () => {
  const g = navSheetGroups({ leagueName: 'Revivalry', core: rows('Today'), tools: rows('Trade Hub'), general: rows('News'), account: rows('Account') });
  assert.deepEqual(g.map((x) => [x.id, x.title]), [['league', 'Revivalry'], ['tools', 'GM Tools'], ['general', 'General'], ['account', 'Account']]);
});

test('groups: no league groups outside a league; empty groups dropped', () => {
  const g = navSheetGroups({ leagueName: null, core: rows('Today'), tools: rows('Trade Hub'), general: rows('News'), account: [] });
  assert.deepEqual(g.map((x) => x.id), ['general']);
});

test('search copy mentions players only with a league', () => {
  assert.match(navSheetSearchCopy(true).label, /players/);
  assert.doesNotMatch(navSheetSearchCopy(false).label, /players/);
  assert.ok(navSheetNoMatch(false, ' zz ').includes('“zz”'));
});

test('inside the Fantasy Sim the place group leads, General and Account follow, and the real-league groups go', () => {
  const g = navSheetGroups({ leagueName: 'Revivalry', place: { title: 'Fantasy Sim', rows: rows('Fantasy Sim home', 'Leagues') }, core: rows('Today'), tools: rows('Trade Hub'), general: rows('News'), account: rows('Account') });
  assert.deepEqual(g.map((x) => [x.id, x.title]), [['place', 'Fantasy Sim'], ['general', 'General'], ['account', 'Account']]);
});

test('the open-a-league note is only for a place with neither a league nor a Sim group', () => {
  assert.equal(navSheetNoLeagueNote(false, false), NAV_SHEET_NO_LEAGUE_NOTE);
  assert.equal(navSheetNoLeagueNote(false, true), null);
  assert.equal(navSheetNoLeagueNote(true, false), null);
});

