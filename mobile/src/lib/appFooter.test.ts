// Run with: node --experimental-strip-types --test src/lib/appFooter.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FOOTER_MAX_WIDTH, footerActiveTab, footerClearance, footerEnabled, footerFamilyTarget, footerLeagueOf, footerRouteAllowed, footerTabTarget, footerTabs, tradesPaneTabKey } from './appFooter.ts';
import { BAR_PILL_HEIGHT, barPillBottomOffset } from './bottomBarMetrics.ts';

const L = { leagueId: '123', leagueName: 'The League' };
const ESPN = { leagueId: 'espn:1:2026', leagueName: 'Imported' };

test('one bar on every screen: five tabs, or four for the Beginner Desk', () => {
  assert.deepEqual(footerTabs().map((t) => t.label), ['Desk', 'Team', 'Trades', 'Players', 'More']);
  assert.deepEqual(footerTabs(true).map((t) => t.label), ['Desk', 'My team', 'Learn', 'More']);
  for (const t of [...footerTabs(false), ...footerTabs(true)]) assert.ok(t.glyph && t.label);
});

test('league comes from route params only when both are present', () => {
  assert.deepEqual(footerLeagueOf({ leagueId: '1', leagueName: 'A' }), { leagueId: '1', leagueName: 'A' });
  assert.equal(footerLeagueOf({ leagueId: '1' }), null);
  assert.equal(footerLeagueOf(undefined), null);
});

test('lit tab by route', () => {
  for (const r of ['Desk', 'DeskEdit', 'Home', 'Dashboard']) assert.equal(footerActiveTab(r), 'desk', r);
  for (const r of ['MyTeam', 'Waivers', 'Matchup', 'GmPlan', 'FantasySim']) assert.equal(footerActiveTab(r), 'team', r);
  for (const r of ['Players', 'PlayerDetail', 'PlayerCompare']) assert.equal(footerActiveTab(r), 'players', r);
  for (const r of ['Trades', 'TradeHistory', 'TradeOffer']) assert.equal(footerActiveTab(r), 'trades', r);
  for (const r of ['More', 'News', 'Teams', 'Community', 'Games']) assert.equal(footerActiveTab(r), 'more', r);
  assert.equal(footerActiveTab('Learn', true), 'learn');
  assert.equal(footerActiveTab(undefined), null);
});

test('beginner: Trades and Players pages light More because those tabs are not there', () => {
  assert.equal(footerActiveTab('Trades', true), 'more');
  assert.equal(footerActiveTab('Players', true), 'more');
  assert.equal(footerActiveTab('MyTeam', true), 'team');
});

test('tab targets: every tab goes somewhere, ESPN leagues only to supported screens', () => {
  for (const t of footerTabs(false)) assert.ok(footerTabTarget(t.key, L), t.key);
  for (const t of footerTabs(true)) assert.ok(footerTabTarget(t.key, null), t.key);
  assert.equal(footerTabTarget('desk', null)?.name, 'Desk');
  assert.equal(footerTabTarget('learn', null)?.name, 'Learn');
  assert.equal(footerTabTarget('more', L)?.params?.leagueId, '123');
  assert.equal(footerTabTarget('trades', L)?.name, 'Trades');
  assert.equal(footerTabTarget('players', L)?.name, 'Players');
  const espnTrades = footerTabTarget('trades', ESPN);
  assert.equal(espnTrades?.name, 'Trades');
  assert.equal(espnTrades?.params?.initialTab, 'make');
  assert.equal(footerTabTarget('nope', L), null);
});

test('no league: Team, Trades and Players open the connect state', () => {
  for (const key of ['team', 'trades', 'players']) {
    const t = footerTabTarget(key, null);
    assert.equal(t?.name, 'Home', key);
    assert.equal(t?.params?.openAddLeague, true, key);
  }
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
});

test('clearance is the pill stack, smaller than the floating orb stack', () => {
  assert.equal(footerClearance(34, 24), barPillBottomOffset(34) + BAR_PILL_HEIGHT + 24);
  assert.ok(footerClearance(0, 24) < 112 + 24);
});
