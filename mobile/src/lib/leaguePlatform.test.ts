import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { ESPN_COOKIE_STEPS, ESPN_LOGIN_WHY, ESPN_SUPPORTED_ROUTES, IMPORTED_LEAGUE_ROUTES, LEAGUE_SCREEN_ROUTE, espnCredentialFailureMessage, espnRouteSupported, espnSeasonOptions, importDefaultSeason, firstLeagueFor, leagueServes, importedPlatformLabel, isEspnLeagueId, leagueHomeRoute, leagueRecapAvailable, leaguePlatformName, leaguePlatformUrl, notAvailableMessage, rosterNewsAvailable } from './leaguePlatform.ts';
import { glanceEspnNote, glanceFailedNote } from './leaguesGlance.ts';

test('recognises ESPN league ids by their prefix', () => {
  assert.equal(isEspnLeagueId('espn:42654852:2026'), true);
  assert.equal(isEspnLeagueId('1180112345678901234'), false);
  assert.equal(isEspnLeagueId(undefined), false);
});

test('Yahoo leagues are imported leagues with their own label', () => {
  assert.equal(isEspnLeagueId('yahoo:461.l.12345:2026'), true);
  assert.equal(notAvailableMessage('yahoo:461.l.12345:2026'), 'Not available for Yahoo leagues.');
});

test('Fleaflicker and MFL leagues are imported leagues with their own label', () => {
  assert.equal(isEspnLeagueId('fleaflicker:206154:2025'), true);
  assert.equal(isEspnLeagueId('mfl:10015:2025'), true);
  assert.equal(isEspnLeagueId('unknown:1:2025'), false);
  assert.equal(importedPlatformLabel('mfl:10015:2025'), 'MFL');
  assert.equal(notAvailableMessage('fleaflicker:206154:2025'), 'Not available for Fleaflicker leagues.');
  assert.equal(notAvailableMessage('espn:1:2026'), 'Not available for ESPN leagues.');
  assert.equal(leagueHomeRoute('mfl:10015:2025'), 'Dashboard');
});

test('every league opens on its Dashboard', () => {
  assert.equal(leagueHomeRoute('espn:42654852:2026'), 'Dashboard');
  assert.equal(leagueHomeRoute('1180112345678901234'), 'Dashboard');
});

test('only the screens ESPN can feed are supported', () => {
  for (const route of ['Dashboard', 'Matchup', 'MyTeam', 'Trades', 'Players', 'PlayerDetail', 'Teams']) {
    assert.equal(espnRouteSupported(route), true, route);
  }
  for (const route of ['Waivers', 'Alerts', 'GmPlan', 'DraftCenter', 'LeagueDetail']) {
    assert.equal(espnRouteSupported(route), false, route);
  }
});

test('ESPN leagues get their own glance note, not the "Couldn\'t load" one', () => {
  const failed = [
    { league_id: 'espn:1:2026', league_name: 'ESPN Dynasty', reason: 'espn_not_supported' },
    { league_id: '99', league_name: 'Broken', reason: 'unavailable' },
  ];
  assert.equal(glanceFailedNote(failed), "Couldn't load 1 league right now: Broken.");
  assert.equal(glanceEspnNote(failed), 'Not available for ESPN leagues: ESPN Dynasty. Open it from My Team.');
  assert.equal(glanceEspnNote([failed[1]]), '');
});

test('ESPN login copy explains both cookies and prefers the server message', () => {
  assert.match(ESPN_COOKIE_STEPS.join(' '), /espn_s2/);
  assert.match(ESPN_COOKIE_STEPS.join(' '), /SWID/);
  assert.match(ESPN_LOGIN_WHY, /encrypted/);
  assert.equal(espnCredentialFailureMessage({ reason: 'x', message: 'Server says.' }), 'Server says.');
  assert.match(espnCredentialFailureMessage({ reason: 'not_configured' }), /isn't available right now/);
  assert.match(espnCredentialFailureMessage(null), /Check both values/);
});

test("Trade Hub only mounts the multi-team module for non-ESPN leagues (web TradeHubContent has the same guard)", () => {
  const source = readFileSync(join(process.cwd(), "src/screens/TradeHubScreen.tsx"), "utf8");
  assert.match(source, /isForYou && !isEspnLeagueId\(leagueId\) \? <MultiTeamIdeasSection/);
});

test("league platform name and link: Sleeper by default, the imported platform otherwise, a link only for Sleeper", () => {
  assert.equal(leaguePlatformName("123"), "Sleeper");
  assert.equal(leaguePlatformName("espn:1:2026"), "ESPN");
  assert.equal(leaguePlatformUrl("123"), "https://sleeper.com/leagues/123");
  assert.equal(leaguePlatformUrl("espn:1:2026"), null);
  assert.equal(leaguePlatformUrl(null), null);
});

test("the weekly recap exists for Sleeper leagues only; every imported platform has none", () => {
  assert.equal(leagueRecapAvailable("123"), true);
  for (const id of ["espn:1:2026", "yahoo:1:2026", "mfl:1:2026", "fleaflicker:1:2026"]) assert.equal(leagueRecapAvailable(id), false, id);
  assert.equal(leagueRecapAvailable(null), true);
});

test("every place that asks for a league recap goes through the one helper", () => {
  const root = join(import.meta.dirname, "..");
  for (const name of ["screens/DashboardScreen.tsx", "components/GmOrb.tsx", "lib/useRosterAlerts.ts", "screens/NewsScreen.tsx"]) {
    assert.match(readFileSync(join(root, name), "utf8"), /leagueRecapAvailable\(/, name);
  }
});

test("imported leagues have no roster news feed: nobody asks for it, so no screen offers a retry that cannot work", () => {
  assert.equal(rosterNewsAvailable("123"), true);
  for (const id of ["espn:1:2026", "yahoo:1:2026", "mfl:1:2026", "fleaflicker:1:2026", "", null]) assert.equal(rosterNewsAvailable(id), false, String(id));
  for (const name of ["lib/useRosterAlerts.ts", "lib/unreadAlertsRule.ts", "screens/NewsScreen.tsx"]) {
    assert.match(readFileSync(join(import.meta.dirname, "..", name), "utf8"), /rosterNewsAvailable\(/, name);
  }
});

test('the supported screens are exactly those whose league route the platform serves', () => {
  for (const [screen, route] of Object.entries(LEAGUE_SCREEN_ROUTE)) {
    assert.equal(ESPN_SUPPORTED_ROUTES.has(screen), IMPORTED_LEAGUE_ROUTES.includes(route), screen);
    assert.equal(espnRouteSupported(screen), leagueServes('espn:1:2026', route), screen);
  }
  // Today and Matchup open (the gate used to ignore this list and refuse both).
  assert.equal(espnRouteSupported('Dashboard'), true);
  assert.equal(espnRouteSupported('Matchup'), true);
});

test('leagueServes: Sleeper answers every route; an imported league only the listed ones', () => {
  assert.equal(leagueServes('123', '/waivers'), true);
  for (const id of ['espn:1:2026', 'yahoo:1:2026', 'mfl:1:2026', 'fleaflicker:1:2026']) {
    assert.equal(leagueServes(id, '/dashboard'), true, id);
    assert.equal(leagueServes(id, '/players/search'), true, id);
    assert.equal(leagueServes(id, '/players/9221/rank'), true, id);
    assert.equal(leagueServes(id, '/archive'), true, id);
    assert.equal(leagueServes(id, '/waivers'), false, id);
    assert.equal(leagueServes(id, '/idp/values'), false, id);
    assert.equal(leagueServes(id, '/games/season-sim'), false, id);
    assert.equal(leagueServes(id, '/guillotine'), false, id);
    assert.equal(leagueServes(id, '/teams/3/sheet'), false, id);
  }
});

test('the screen gate follows the list and the block page offers only screens that open', () => {
  const screens = readFileSync(join(process.cwd(), 'src/navigation/screens.tsx'), 'utf8');
  assert.match(screens, /function withEspnGate\(routeName: string, Screen[^)]*\)[^{]*\{\s*\/\/[^\n]*\n\s*if \(espnRouteSupported\(routeName\)\) return Screen;/);
  assert.match(screens, /withEspnGate\('Dashboard', DashboardScreen\)/);
  assert.match(screens, /withEspnGate\('Matchup', MatchupScreen\)/);
  const block = readFileSync(join(process.cwd(), 'src/components/EspnUnavailableScreen.tsx'), 'utf8');
  assert.match(block, /actionLabel=\{espnRouteSupported\('Dashboard'\)/);
  assert.match(block, /secondaryLabel=\{espnRouteSupported\('Trades'\)/);
  assert.equal(espnRouteSupported('Dashboard') && espnRouteSupported('Trades'), true);
});

test('Today and Matchup skip the reads an imported league cannot answer', () => {
  const today = readFileSync(join(process.cwd(), 'src/screens/DashboardScreen.tsx'), 'utf8');
  for (const route of ['/games/season-sim', '/guillotine', '/waivers']) assert.ok(today.includes(`leagueServes(leagueId, '${route}')`), route);
  const matchup = readFileSync(join(process.cwd(), 'src/screens/MatchupScreen.tsx'), 'utf8');
  assert.match(matchup, /leagueServes\(leagueId, '\/guillotine'\)/);
  assert.match(matchup, /guillotineAsked && guillotineQuery\.isPending/);
});

test('a row that opens "the last league" skips imported leagues the screen cannot open for', () => {
  const imported = { leagueId: 'espn:1:2026' };
  const sleeper = { leagueId: '99' };
  assert.equal(firstLeagueFor('GmPlan', [imported, sleeper]), sleeper);
  assert.equal(firstLeagueFor('Dashboard', [imported, sleeper]), imported);
  assert.equal(firstLeagueFor('Games', [imported]), null);
  assert.equal(firstLeagueFor('Games', [null, undefined]), null);
});

test('player cards do not offer an offer or trade ideas an imported league cannot build', () => {
  const source = readFileSync(join(process.cwd(), 'src/components/PlayerLeagueActions.tsx'), 'utf8');
  assert.match(source, /leagueServes\(leagueId, '\/trade-target'\)/);
  assert.match(source, /leagueServes\(leagueId, '\/trade-finder'\)/);
});

test('League Rankings rows are not tappable, and no odds section is drawn, when the platform has no team sheet or odds', () => {
  const teams = readFileSync(join(process.cwd(), 'src/screens/TeamsScreen.tsx'), 'utf8');
  assert.match(teams, /canOpenTeam = leagueServes\(leagueId, '\/teams\/0\/sheet'\)/);
  assert.match(teams, /showPlayoffOdds=\{leagueServes\(leagueId, '\/playoff-odds'\)\}/);
  assert.equal(leagueServes('espn:1:2026', '/teams/0/sheet'), false);
  assert.equal(leagueServes('123', '/teams/0/sheet'), true);
});

test('the import season picker defaults to the season in effect and still offers others', () => {
  assert.equal(importDefaultSeason(new Date(2027, 0, 1)), 2026);
  assert.equal(importDefaultSeason(new Date(2027, 7, 31)), 2026);
  assert.equal(importDefaultSeason(new Date(2027, 8, 9)), 2027);
  assert.deepEqual(espnSeasonOptions(new Date(2026, 11, 31)), [2026, 2025, 2024]);
  assert.deepEqual(espnSeasonOptions(new Date(2027, 0, 1)), [2027, 2026, 2025, 2024]);
  assert.deepEqual(espnSeasonOptions(new Date(2027, 8, 10)), [2027, 2026, 2025]);
});
