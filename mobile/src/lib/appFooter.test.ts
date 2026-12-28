// Run with: node --experimental-strip-types --test src/lib/appFooter.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FOOTER_MAX_WIDTH, footerActiveTab, footerClearance, footerEnabled, footerFamilyTarget, footerLeagueOf, footerRouteAllowed, footerTabTarget, footerTabs, tradesPaneTabKey } from './appFooter.ts';
import { BAR_PILL_HEIGHT, barPillBottomOffset } from './bottomBarMetrics.ts';

const L = { leagueId: '123', leagueName: 'The League' };
const ESPN = { leagueId: 'espn:1:2026', leagueName: 'Imported' };

test('tabs: league row and global row, every tab has an icon and a label', () => {
  assert.deepEqual(footerTabs(true).map((t) => t.label), ['Today', 'Team', 'Trades', 'League']);
  assert.deepEqual(footerTabs(false).map((t) => t.label), ['Desk', 'Moves', 'Play', 'Leagues']);
  for (const t of [...footerTabs(true), ...footerTabs(false)]) assert.ok(t.glyph && t.label);
});

test('league comes from route params only when both are present', () => {
  assert.deepEqual(footerLeagueOf({ leagueId: '1', leagueName: 'A' }), { leagueId: '1', leagueName: 'A' });
  assert.equal(footerLeagueOf({ leagueId: '1' }), null);
  assert.equal(footerLeagueOf(undefined), null);
});

test('lit tab by route', () => {
  assert.equal(footerActiveTab('Dashboard', true), 'today');
  for (const r of ['MyTeam', 'Players', 'Waivers', 'Matchup', 'PlayerDetail']) assert.equal(footerActiveTab(r, true), 'team');
  for (const r of ['Trades', 'TradeHistory', 'TradeOffer']) assert.equal(footerActiveTab(r, true), 'trades');
  for (const r of ['Teams', 'Games', 'Commissioner']) assert.equal(footerActiveTab(r, true), 'league');
  assert.equal(footerActiveTab('Desk', false), 'desk');
  for (const r of ['DeskGame', 'DeskPlayers']) assert.equal(footerActiveTab(r, false), 'desk');
  assert.equal(footerActiveTab('Moves', false), 'moves');
  for (const r of ['Play', 'GmGame', 'SimLobby']) assert.equal(footerActiveTab(r, false), 'play');
  assert.equal(footerActiveTab('Home', false), 'leagues');
  assert.equal(footerActiveTab('News', false), null);
  assert.equal(footerActiveTab('More', false), null);
  assert.equal(footerActiveTab(undefined, false), null);
});

test('tab targets: every tab goes somewhere, ESPN leagues only to supported screens', () => {
  for (const t of footerTabs(true)) assert.ok(footerTabTarget(t.key, L), t.key);
  for (const t of footerTabs(false)) assert.ok(footerTabTarget(t.key, null), t.key);
  assert.equal(footerTabTarget('team', null), null);
  assert.equal(footerTabTarget('trades', L)?.name, 'Trades');
  const espnTrades = footerTabTarget('trades', ESPN);
  assert.equal(espnTrades?.name, 'Trades');
  assert.equal(espnTrades?.params?.initialTab, 'make');
  assert.deepEqual(footerTabs(false).map((t) => footerTabTarget(t.key, null)?.name), ['Desk', 'Moves', 'Play', 'Home']);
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
