// Run with: node --experimental-strip-types --test src/lib/appFooter.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FOOTER_PILL_MAX_WIDTH, footerActiveTab, footerClearance, footerEnabled, footerFamilyTarget, footerOutsideTarget, familyTabKeysAfterFooter, footerLeagueOf, footerPageContext, footerRouteAllowed, footerTabTarget, footerTabs, teamStripTabKey, tradesPaneTabKey } from './appFooter.ts';
import { BAR_PILL_HEIGHT, barPillBottomOffset } from './bottomBarMetrics.ts';

const L = { leagueId: '123', leagueName: 'The League' };
const ESPN = { leagueId: 'espn:1:2026', leagueName: 'Imported' };

test('tabs: ONE bar, the same five items everywhere, each with an icon and a label', () => {
  assert.deepEqual(footerTabs().map((t) => t.label), ['Today', 'Team', 'Trades', 'League', 'More']); // web's shellTabs for a league
  for (const t of footerTabs()) assert.ok(t.glyph && t.label);
});

test('league comes from route params only when both are present', () => {
  assert.deepEqual(footerLeagueOf({ leagueId: '1', leagueName: 'A' }), { leagueId: '1', leagueName: 'A' });
  assert.equal(footerLeagueOf({ leagueId: '1' }), null);
  assert.equal(footerLeagueOf(undefined), null);
});

test('lit tab by route follows the website sections', () => {
  for (const r of ['Dashboard', 'LeagueDetail']) assert.equal(footerActiveTab(r), 'today', r);
  for (const r of ['MyTeam', 'TeamRoster', 'Matchup', 'Players', 'PlayerDetail', 'PlayerCompare', 'Waivers', 'GmPlan', 'DraftCenter']) assert.equal(footerActiveTab(r), 'team', r);
  for (const r of ['Trades', 'TradeHistory', 'TradeOffer']) assert.equal(footerActiveTab(r), 'trades', r);
  for (const r of ['Teams', 'Games', 'Commissioner']) assert.equal(footerActiveTab(r), 'league', r);
  // Anything that is not a section's own page lights More, as on the website.
  for (const r of ['Home', 'Moves', 'Play', 'News', 'More', 'Desk']) assert.equal(footerActiveTab(r), 'more', r);
  assert.equal(footerActiveTab(undefined), null);
});

test('tab targets: page tabs go to the league, ESPN leagues only to supported screens; More opens the menu (no page)', () => {
  const pages = footerTabs().filter((t) => t.key !== 'more');
  assert.deepEqual(pages.map((t) => footerTabTarget(t.key, L)?.name), ['Dashboard', 'MyTeam', 'Trades', 'Teams']);
  assert.equal(footerTabTarget('more', L), null);
  for (const t of pages) assert.equal(footerTabTarget(t.key, null), null, `${t.key} needs a league`);
  const espnTrades = footerTabTarget('trades', ESPN);
  assert.equal(espnTrades?.name, 'Trades');
  assert.equal(espnTrades?.params?.initialTab, 'make');
});

test('Players and Waivers stay reachable: the Team strip keeps every tab while the bar is shown', () => {
  const opts = ['roster', 'players', 'waivers', 'matchup'].map((key) => ({ key }));
  assert.deepEqual(familyTabKeysAfterFooter('team', opts, true).map((o) => o.key), ['roster', 'players', 'waivers', 'matchup']);
});

test('family tabs open the same screens the in-page strip opens', () => {
  assert.equal(footerFamilyTarget('team', 'waivers', L)?.name, 'Waivers');
  assert.equal(footerFamilyTarget('trades', 'trade_finder', L)?.params?.initialTab, 'search');
  assert.equal(footerFamilyTarget('trades', 'nope', L), null);
  assert.equal(tradesPaneTabKey('make'), 'trade_analyzer');
  assert.equal(tradesPaneTabKey(undefined), 'trade_hub');
});

test('where the footer is drawn', () => {
  const base = { routeName: 'Dashboard', simOwnsChrome: false, hideChrome: false };
  assert.equal(footerEnabled(base), true);
  assert.equal(footerEnabled({ ...base, simOwnsChrome: true }), false);
  assert.equal(footerEnabled({ ...base, hideChrome: true }), false);
  // An iPad (any width) has the same footer as a phone: there is no width in the decision.
  assert.equal('windowWidth' in base, false);
  assert.ok(FOOTER_PILL_MAX_WIDTH >= 390 - 24 && FOOTER_PILL_MAX_WIDTH <= 640);
  for (const r of ['Onboarding', 'Paywall', 'TrialLapsed', 'Login']) assert.equal(footerRouteAllowed(r), false, r);
  // The Fantasy Sim home has the Sim bar; an open solo game turns the footer off itself (simOwnsChrome).
  assert.equal(footerRouteAllowed('GmGame'), true);
  assert.equal(footerEnabled({ ...base, routeName: undefined }), false);
  assert.equal(footerEnabled({ ...base, leagueKnown: false }), false); // the last league is still being read: no bar, so the no-league tabs never flash
  // No league (a new account, or the last one removed): the bar still shows, with the website's four tabs (footerTabs(false)); it is not
  // drawn on the first-run flow, the signed-out screens (the bar is only mounted signed in) or tablets, whatever the league.
  assert.equal(footerEnabled({ ...base, routeName: 'Home' }), true);
  assert.equal(footerEnabled({ ...base, routeName: 'Home', hideChrome: true }), false);
  assert.equal(footerEnabled({ ...base, routeName: 'Onboarding' }), false);
});

test('outside a league the bar is "All your leagues": Leagues, Moves, News, More, going to the app\'s matching pages', () => {
  const tabs = footerTabs(false);
  // web-next/src/lib/shellNav.ts shellTabs, no league
  assert.deepEqual(tabs.map((t) => [t.key, t.label, t.glyph]), [['home', 'Leagues', 'leagues'], ['moves', 'Moves', 'moves'], ['news', 'News', 'news'], ['more', 'More', 'more']]);
  assert.deepEqual([footerOutsideTarget('home'), footerOutsideTarget('moves'), footerOutsideTarget('news')], [{ name: 'Home' }, { name: 'Moves' }, { name: 'News' }]);
  assert.equal(footerOutsideTarget('more'), null);
  assert.equal(footerOutsideTarget('sim'), null);
  assert.deepEqual([footerActiveTab('Home', false), footerActiveTab('Moves', false), footerActiveTab('News', false), footerActiveTab('More', false), footerActiveTab('FirstLeagueGuide', false)], ['home', 'moves', 'news', 'more', 'more']);
});

test('a page the table does not list keeps the tab it was opened from lit; the table and the More section stay as they are', () => {
  assert.equal(footerActiveTab('GameDetail', true, 'today'), 'today');
  assert.equal(footerActiveTab('Moves', true, 'team'), 'team');
  assert.equal(footerActiveTab('YourPlayers', true, 'trades'), 'trades');
  // Not opened from a tab (no tabs open): More, today's fallback.
  assert.equal(footerActiveTab('GameDetail', true, null), 'more');
  // The table wins over where the page was opened from.
  assert.equal(footerActiveTab('Players', true, 'today'), 'team');
  assert.equal(footerActiveTab('Trades', true, 'league'), 'trades');
  // More-section pages light More even when opened from a tab.
  for (const r of ['More', 'News', 'Home', 'Community', 'Features']) assert.equal(footerActiveTab(r, true, 'today'), 'more', r);
});

test('clearance is the pill stack, smaller than the floating orb stack', () => {
  assert.equal(footerClearance(34, 24), barPillBottomOffset(34) + BAR_PILL_HEIGHT + 24);
  assert.ok(footerClearance(0, 24) < 112 + 24);
});

test('Team strip: Roster, Players, Waivers and Matchup all switch tabs in place', () => {
  assert.equal(teamStripTabKey('roster'), 'team');
  assert.equal(teamStripTabKey('players'), 'players');
  assert.equal(teamStripTabKey('waivers'), 'waivers');
  assert.equal(teamStripTabKey('matchup'), 'matchup');
  assert.equal(teamStripTabKey('nope'), null);
  assert.equal(footerTabTarget('matchup', L)?.name, 'Matchup');
  assert.equal(footerTabTarget('matchup', null), null);
  assert.equal(footerTabTarget('players', L)?.name, 'Players');
  assert.equal(footerTabTarget('waivers', L)?.name, 'Waivers');
  assert.equal(footerTabTarget('league', L)?.name, 'Teams');
});

test('the smart bar shows the page family\'s own tabs, with the page lit, and nothing on pages outside a family', () => {
  const league = { leagueId: '1001', leagueName: 'Sunday Regulars' };
  const picked: string[] = [];
  const at = (route: string, params?: object, pane: string | null = null) => footerPageContext(route, params, league, pane, (family, key) => picked.push(`${family}:${key}`));
  for (const [route, tab] of [['MyTeam', 'roster'], ['Players', 'players'], ['Waivers', 'waivers'], ['Matchup', 'matchup']] as const) {
    const ctx = at(route);
    assert.equal(ctx?.id, 'family:team');
    assert.deepEqual(ctx?.tabs.map((t) => t.key), ['roster', 'players', 'waivers', 'matchup']);
    assert.equal(ctx?.activeKey, tab);
  }
  assert.equal(at('Trades')?.activeKey, 'trade_hub');
  assert.equal(at('Trades', { initialTab: 'make' })?.activeKey, 'trade_analyzer');
  assert.equal(at('Trades', { initialTab: 'make' }, 'search')?.activeKey, 'trade_finder', 'the pane on screen wins over the one it opened on');
  assert.equal(at('TradeHistory')?.activeKey, 'trade_history');
  assert.equal(at('Games')?.activeKey, 'games');
  for (const route of ['Dashboard', 'PlayerDetail', 'News', 'More', undefined]) assert.equal(at(route as string), null);
  assert.equal(footerPageContext('MyTeam', {}, null, null, () => undefined), null, 'no league, no page tabs');
  at('Players')?.onSelect('waivers');
  assert.deepEqual(picked, ['team:waivers']);
});

test('an imported league only gets page tabs it can open', () => {
  const ctx = footerPageContext('Trades', {}, { leagueId: 'espn:55', leagueName: 'Office' }, 'make', () => undefined);
  if (ctx) assert.ok(!ctx.tabs.some((t) => t.key === 'trade_hub' || t.key === 'trade_finder'));
});
