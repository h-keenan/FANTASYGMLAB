import assert from 'node:assert/strict';
import { test } from 'node:test';

import { placeKey, type Place } from './headerPlace.ts';
import { resetPlaceMemory, rememberRoute, routeForSwitch } from './placeMemory.ts';
import { homeRouteFor, isPlaceRootRoute, landingRoute, placeBarActive, placeBarTabs, placeForRoute, placeMenuRows, placeMenuTarget, placeTabTarget, rememberedRouteApplies } from './placeRoutes.ts';
import { espnRouteSupported } from './leaguePlatform.ts';
import { ALL_ROUTES } from '../navigation/routeTable.ts';

const L = { leagueId: 'L1', leagueName: 'Corner Booth' };
const league: Place = { kind: 'league', leagueId: 'L1', leagueName: 'Corner Booth' };

test('a route is in one place, or in none', () => {
  const cases: [string, object | undefined, Place | null][] = [
    ['Dashboard', L, league],
    ['PlayerDetail', { ...L, playerId: 'P1' }, league],
    ['Home', undefined, { kind: 'all' }],
    ['Moves', undefined, { kind: 'all' }],
    ['News', undefined, { kind: 'all' }],
    ['News', L, league],
    ['GmGame', undefined, { kind: 'simHome', page: 'home' }],
    ['GmGame', { gameId: 'G1' }, { kind: 'solo', gameId: 'G1' }],
    ['SimLeagues', undefined, { kind: 'simHome', page: 'leagues' }],
    ['SimLobbyDetail', { code: 'K7QX2M' }, { kind: 'simHome', page: 'leagues' }],
    // Social keeps the place it was opened from; with none carried it is like More and Account.
    ['Friends', undefined, null],
    ['Friends', { tab: 'chats', ...L }, league],
    ['Friends', { sim: 'home' }, { kind: 'simHome', page: 'friends' }],
    ['Friends', { sim: 'S1' }, { kind: 'simLeague', id: 'S1', section: 'home' }],
    ['SimDailyBoard', undefined, { kind: 'simHome', page: 'daily' }],
    ['SimGauntlet', undefined, { kind: 'simHome', page: 'gauntlet' }],
    ['SimLeagueDetail', { id: 'S1' }, { kind: 'simLeague', id: 'S1', section: 'home' }],
    ['SimLeagueLineup', { id: 'S1' }, { kind: 'simLeague', id: 'S1', section: 'lineup' }],
    ['SimLeagueFeed', { id: 'S1' }, { kind: 'simLeague', id: 'S1', section: 'league' }],
    ['SimLeagueChat', { id: 'S1' }, { kind: 'simLeague', id: 'S1', section: 'chat' }],
    ['SimLeagueDetail', undefined, null],
    ['More', undefined, null],
    ['Paywall', undefined, null],
  ];
  for (const [name, params, place] of cases) assert.deepEqual(placeForRoute(name, params), place, `${name} ${JSON.stringify(params)}`);
  assert.equal(placeForRoute(undefined, undefined), null);
});

test('every route name that names a Sim page is in the app\'s route table', () => {
  for (const name of ['GmGame', 'SimLeagues', 'SimLeagueDetail', 'SimLeagueLineup', 'SimLeaguePlayers', 'SimLeagueFeed', 'SimLeagueTrades', 'SimLeagueChat', 'SimLeagueCommissioner', 'Friends', 'Home', 'News']) assert.ok(ALL_ROUTES.includes(name), name);
});

test('only a place\'s own root pages carry the whole header button', () => {
  for (const r of ['Home', 'News', 'GmGame', 'SimLeagueDetail', 'SimLeagueTrades']) assert.equal(isPlaceRootRoute(r), true, r);
  for (const r of ['SimLeaderboard', 'SimProfile', 'Friends', 'Dashboard', 'More']) assert.equal(isPlaceRootRoute(r), false, r);
});

test('each place opens its home, and the bar tabs of a Sim place go to real pages', () => {
  assert.deepEqual(homeRouteFor({ kind: 'all' }), { name: 'Home' });
  assert.deepEqual(homeRouteFor(league), { name: 'Dashboard', params: L });
  assert.deepEqual(homeRouteFor({ kind: 'simHome', page: 'friends' }), { name: 'GmGame' });
  assert.deepEqual(homeRouteFor({ kind: 'simLeague', id: 'S1', section: 'chat' }), { name: 'SimLeagueDetail', params: { id: 'S1' } });
  assert.deepEqual(homeRouteFor({ kind: 'solo', gameId: 'G1' }), { name: 'GmGame', params: { gameId: 'G1' } });
  const places: Place[] = [{ kind: 'all' }, { kind: 'simHome', page: 'home' }, { kind: 'simLeague', id: 'S1', section: 'home' }];
  for (const place of places) {
    for (const tab of placeBarTabs(place)) {
      if (tab.key === 'more') continue;
      const target = placeTabTarget(place, tab.key);
      assert.ok(target && ALL_ROUTES.includes(target.name), `${placeKey(place)} ${tab.key} leads somewhere`);
      // The tab opens a page that is in the same place, and lights itself.
      assert.equal(placeKey(placeForRoute(target.name, target.params) as Place), placeKey(place));
    }
  }
  assert.equal(placeTabTarget({ kind: 'simHome', page: 'home' }, 'more'), null);
  assert.equal(placeBarActive({ kind: 'simHome', page: 'friends' }), 'home');
});

test('last page memory: back to where you were in that place, else its home', () => {
  resetPlaceMemory();
  const sim: Place = { kind: 'simHome', page: 'home' };
  assert.deepEqual(routeForSwitch(league), { name: 'Dashboard', params: L });
  rememberRoute(league, 'Waivers', { ...L });
  rememberRoute(sim, 'SimLeagues', undefined);
  assert.deepEqual(routeForSwitch(league), { name: 'Waivers', params: L });
  assert.deepEqual(routeForSwitch(sim), { name: 'SimLeagues', params: {} });
  // A page that no longer applies falls back to the home.
  rememberRoute({ kind: 'simLeague', id: 'S1', section: 'home' }, 'SimLeagueTrades', { id: 'S9' });
  assert.deepEqual(routeForSwitch({ kind: 'simLeague', id: 'S1', section: 'home' }), { name: 'SimLeagueDetail', params: { id: 'S1' } });
  // Params that cannot be written down are not remembered.
  rememberRoute({ kind: 'all' }, 'News', { cb: () => 1 });
  assert.deepEqual(routeForSwitch({ kind: 'all' }), { name: 'Home' });
  resetPlaceMemory();
});

test('an imported league drops a remembered page it cannot open', () => {
  const espn: Place = { kind: 'league', leagueId: 'mfl:10015:2025', leagueName: 'Imported' };
  const params = { leagueId: 'mfl:10015:2025', leagueName: 'Imported' };
  assert.equal(rememberedRouteApplies(espn, { name: 'Waivers', params }), espnRouteSupported('Waivers'));
  assert.equal(rememberedRouteApplies(league, { name: 'Waivers', params: L }), true);
  assert.deepEqual(landingRoute(espn, { name: 'GmGame', params: {} }), { name: 'Dashboard', params });
  assert.deepEqual(landingRoute(league, { name: 'MyTeam', params: L }), { name: 'MyTeam', params: L });
});

test("a friends league's draft room and season review keep that league's bar and their own page title", () => {
  for (const name of ['SimLeagueDraft', 'SimLeagueSeason']) {
    const place = placeForRoute(name, { id: 'S1' });
    assert.deepEqual(place, { kind: 'simLeague', id: 'S1', section: 'home' }, name);
    assert.equal(isPlaceRootRoute(name), false, name);
  }
});

const allOn = { daily: true, gauntlet: true, chat: true };

test('the app menu lists the Fantasy Sim group of a Sim place, each row with a page that exists', () => {
  const home = placeMenuRows({ kind: 'simHome', page: 'home' }, allOn);
  assert.deepEqual(home?.rows.map((r) => [r.label, r.target.name]), [
    ['Fantasy Sim home', 'GmGame'],
    ['Leagues', 'SimLeagues'],
    ['Daily Season', 'SimDailyBoard'],
    ['The Gauntlet', 'SimGauntlet'],
  ]);
  const sim = placeMenuRows({ kind: 'simLeague', id: 'S1', section: 'home' }, allOn);
  assert.deepEqual(sim?.rows.map((r) => [r.label, r.target.name, r.target.params]), [
    ['Fantasy Sim home', 'GmGame', undefined],
    ['League home', 'SimLeagueDetail', { id: 'S1' }],
    ['Team', 'SimLeagueLineup', { id: 'S1' }],
    ['Players', 'SimLeaguePlayers', { id: 'S1' }],
    ['Trades', 'SimLeagueTrades', { id: 'S1' }],
    ['League standings', 'SimLeagueFeed', { id: 'S1' }],
    ['Chat', 'SimLeagueChat', { id: 'S1' }],
  ]);
  for (const row of [...(home?.rows ?? []), ...(sim?.rows ?? [])]) assert.ok(ALL_ROUTES.includes(row.target.name as never), row.target.name);
});

test('the app menu leaves out switched-off pages, and a real league or All your leagues has no Sim group', () => {
  assert.deepEqual(placeMenuRows({ kind: 'simHome', page: 'home' })?.rows.map((r) => r.key), ['home', 'leagues']);
  assert.deepEqual(placeMenuRows({ kind: 'simHome', page: 'home' }, { daily: false, gauntlet: true, chat: false })?.rows.map((r) => r.key), ['home', 'leagues', 'gauntlet']);
  assert.deepEqual(placeMenuRows({ kind: 'simLeague', id: 'S1', section: 'home' })?.rows.map((r) => r.key), ['sim', 'home', 'team', 'players', 'trades', 'league']);
  assert.equal(placeMenuRows(league, allOn), null);
  assert.equal(placeMenuRows({ kind: 'all' }, allOn), null);
  assert.equal(placeMenuTarget(league, 'home'), null);
});

test('a solo game lists the Sim home group', () => {
  assert.deepEqual(placeMenuRows({ kind: 'solo', gameId: 'G1' })?.rows.map((r) => r.key), ['home', 'leagues']);
});
