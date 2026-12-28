// Run with: node --experimental-strip-types --test src/lib/appFooter.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FOOTER_MAX_WIDTH, footerActiveTab, footerClearance, footerEnabled, footerFamilyTarget, footerLeagueOf, footerRouteAllowed, footerTabTarget, footerTabs, tradesPaneTabKey } from './appFooter.ts';
import { BAR_PILL_HEIGHT, barPillBottomOffset } from './bottomBarMetrics.ts';

const L = { leagueId: '123', leagueName: 'The League' };
const ESPN = { leagueId: 'espn:1:2026', leagueName: 'Imported' };

test('tabs: ONE bar, the same five items everywhere, each with an icon and a label', () => {
  assert.deepEqual(footerTabs().map((t) => t.label), ['Today', 'Team', 'Players', 'Waivers', 'Trades']);
  for (const t of footerTabs()) assert.ok(t.glyph && t.label);
});

test('league comes from route params only when both are present', () => {
  assert.deepEqual(footerLeagueOf({ leagueId: '1', leagueName: 'A' }), { leagueId: '1', leagueName: 'A' });
  assert.equal(footerLeagueOf({ leagueId: '1' }), null);
  assert.equal(footerLeagueOf(undefined), null);
});

test('lit tab by route', () => {
  for (const r of ['Dashboard', 'Matchup']) assert.equal(footerActiveTab(r), 'today', r);
  for (const r of ['MyTeam', 'TeamRoster']) assert.equal(footerActiveTab(r), 'team', r);
  for (const r of ['Players', 'PlayerDetail', 'PlayerCompare']) assert.equal(footerActiveTab(r), 'players', r);
  assert.equal(footerActiveTab('Waivers'), 'waivers');
  for (const r of ['Trades', 'TradeHistory', 'TradeOffer']) assert.equal(footerActiveTab(r), 'trades', r);
  // Pages from the menu light none of the five (and the retired Desk pages light nothing).
  for (const r of ['Home', 'Moves', 'Play', 'News', 'More', 'GmPlan', 'DraftCenter', 'Teams', 'Commissioner', 'Desk']) assert.equal(footerActiveTab(r), null, r);
  assert.equal(footerActiveTab(undefined), null);
});

test('tab targets: every tab goes to the league, ESPN leagues only to supported screens', () => {
  for (const t of footerTabs()) assert.ok(footerTabTarget(t.key, L), t.key);
  assert.deepEqual(footerTabs().map((t) => footerTabTarget(t.key, L)?.name), ['Dashboard', 'MyTeam', 'Players', 'Waivers', 'Trades']);
  for (const t of footerTabs()) assert.equal(footerTabTarget(t.key, null), null, `${t.key} needs a league`);
  const espnTrades = footerTabTarget('trades', ESPN);
  assert.equal(espnTrades?.name, 'Trades');
  assert.equal(espnTrades?.params?.initialTab, 'make');
});

test('family tabs open the same screens the in-page strip opens', () => {
  assert.equal(footerFamilyTarget('team', 'waivers', L)?.name, 'Waivers');
  assert.equal(footerFamilyTarget('trades', 'trade_finder', L)?.params?.initialTab, 'search');
  assert.equal(footerFamilyTarget('trades', 'nope', L), null);
  assert.equal(tradesPaneTabKey('make'), 'trade_analyzer');
  assert.equal(tradesPaneTabKey(undefined), 'trade_hub');
});

test('where the footer is drawn', () => {
  const base = { routeName: 'Dashboard', windowWidth: 390, simOwnsChrome: false, hideChrome: false };
  assert.equal(footerEnabled(base), true);
  assert.equal(footerEnabled({ ...base, simOwnsChrome: true }), false);
  assert.equal(footerEnabled({ ...base, hideChrome: true }), false);
  assert.equal(footerEnabled({ ...base, windowWidth: FOOTER_MAX_WIDTH }), false);
  for (const r of ['Onboarding', 'GmGame', 'Paywall', 'TrialLapsed', 'Login']) assert.equal(footerRouteAllowed(r), false, r);
  assert.equal(footerEnabled({ ...base, routeName: undefined }), false);
  // No league to go to (signed in, none connected): no bar.
  assert.equal(footerEnabled({ ...base, hasLeague: false }), false);
  assert.equal(footerEnabled({ ...base, hasLeague: true }), true);
});

test('clearance is the pill stack, smaller than the floating orb stack', () => {
  assert.equal(footerClearance(34, 24), barPillBottomOffset(34) + BAR_PILL_HEIGHT + 24);
  assert.ok(footerClearance(0, 24) < 112 + 24);
});
