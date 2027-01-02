import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { acrossCells, buildDeskMenu, buildSimMenu, footProLabel, leagueCells, playItems, simLeagueCells, startCells } from './headerMenu.ts';
import { placeBarTabs, placeMenuGroup } from './headerPlace.ts';
import { resolveLegacyRedirect } from './homeRedirects.ts';
import { navSheetGroups } from './navSheet.ts';
import { EMPTY_SWITCHER_SOURCES } from './placeSwitcher.ts';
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

// The header menu replaced the switcher and holds every place and page the switcher and the More sheet list: nothing may be missing from it.
test('the header menu still reaches every place the switcher listed and every destination of the More sheet', () => {
  const on = { daily: true, gauntlet: true, chat: true };
  const orb = read('components/GmOrb.tsx');
  // Every row of the More sheet's general group has a place in the menu (Fantasy Sim is the switch's second side, Your leagues the list).
  const across = acrossCells('app').map((c) => c.label);
  for (const label of ['Moves', 'NFL games', 'Your players', 'News', 'Social']) assert.ok(across.includes(label), label);
  for (const label of ['Features', 'First league guide']) {
    assert.match(orb, new RegExp(`label: '${label}'`));
    assert.ok(startCells().some((c) => c.name === label), label);
  }
  assert.ok(startCells().some((c) => c.key === 'sample'));
  // Every league page of the More sheet is a cell of the league grid.
  const gridKeys = leagueCells().map((c) => c.key);
  for (const key of ['dashboard', 'my-team', 'matchup', 'waivers', 'league-rankings', 'players', 'trade-hub', 'gm-plan', 'draft-center', 'games', 'commissioner']) assert.ok(gridKeys.includes(key), key);
  // Every place of the switcher: All your leagues, each league, the Sim home, Sim leagues and solo games.
  const sources = { ...EMPTY_SWITCHER_SOURCES, leagues: { status: 'on' as const, data: [{ id: 'S1', name: 'Sim One', kind: 'friends', status: 'playing', is_member: true, teams: 4, week_label: 'Week 1' }] } as never, games: { status: 'on' as const, data: [{ id: 'G1', status: 'drafting', settings: { teams: 12 } }] } as never };
  const input = { place: { kind: 'all' as const }, leagues: [{ league_id: 'L1', league_name: 'One' }], sources, query: '', sport: null };
  assert.equal(buildDeskMenu(input).all.place.kind, 'all');
  assert.deepEqual(buildDeskMenu(input).leagues.map((r) => r.title), ['One']);
  assert.equal(buildSimMenu(input).home?.place.kind, 'simHome');
  assert.deepEqual(buildSimMenu(input).rows.map((r) => r.place.kind).sort(), ['simLeague', 'solo']);
  // The Sim pages: each item of the Sim menu group is a Play row, Start or join a league, or a cell of the Sim league grid.
  for (const key of placeMenuGroup({ kind: 'simHome', page: 'home' }, { sim: on })!.items.map((i) => i.key)) assert.ok(key === 'leagues' || playItems(on).some((i) => i.key === key), key);
  for (const key of placeMenuGroup({ kind: 'simLeague', id: 'S1', section: 'home' }, { sim: on })!.items.map((i) => i.key)) assert.ok(key === 'sim' || simLeagueCells(on).some((c) => c.key === key), key);
  // Anything switched off is not drawn; the foot follows the plan.
  assert.deepEqual(playItems({ daily: false, gauntlet: false, chat: false }).map((i) => i.key), ['home']);
  assert.ok(!simLeagueCells({ daily: false, gauntlet: false, chat: false }).some((c) => c.key === 'chat'));
  assert.deepEqual([footProLabel(false), footProLabel(true), footProLabel(null)], ['See Pro', 'Pro', null]);
  // The app sheet opens every grid page by the same route names as the More sheet.
  const sheet = read('components/PlaceSwitcherSheet.tsx');
  for (const route of ["'Moves'", "'NflGames'", "'YourPlayers'", "'Features'", "'FirstLeagueGuide'", "'SampleLeague'", "'Paywall'", "'More'", "'SimLeagues'"]) assert.ok(sheet.includes(route), route);
});
