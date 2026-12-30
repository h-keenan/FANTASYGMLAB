import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ORB_TABS } from './orbTabs.ts';
import { TRADES_TAB_OPTIONS, tabForNavigation, handoffApplied, importedTradesNotice } from './tradesTabs.ts';

test('Trades screen tab labels match the GM orb Trades search labels, in order', () => {
  const orbTabs = ORB_TABS.Trades.filter((tab) => tab.params?.initialTab);
  assert.deepEqual(
    TRADES_TAB_OPTIONS.map((tab) => tab.label),
    orbTabs.map((tab) => tab.label),
  );
});

test('each Trades tab opens the same initialTab key the orb search passes', () => {
  for (const option of TRADES_TAB_OPTIONS) {
    const orb = ORB_TABS.Trades.find((tab) => tab.label === option.label);
    assert.equal(orb?.params?.initialTab, option.key);
  }
});

test('the web wording is Ideas / Finder / Grade a trade', () => {
  assert.deepEqual(
    TRADES_TAB_OPTIONS.map((tab) => tab.label),
    ['Ideas', 'Finder', 'Grade a trade'],
  );
});

test('a navigation names its tab; a highlighted player alone means the Hub board', () => {
  assert.equal(tabForNavigation({ initialTab: 'make' }), 'make');
  assert.equal(tabForNavigation({ highlightPlayerId: 'p1' }), 'block');
  assert.equal(tabForNavigation({}), null);
  assert.equal(tabForNavigation(undefined), null);
});

test('a hand-off re-applies for a new navigation with equal content, not for a re-render or a return to the tab', () => {
  const first = { token: { a: 1 }, id: 'p1' };
  assert.equal(handoffApplied(first, { token: first.token, id: 'p1' }), true);
  assert.equal(handoffApplied(first, { token: { a: 1 }, id: 'p1' }), false);
  assert.equal(handoffApplied(first, { token: first.token, id: 'p2' }), false);
});

test('the Trades host keys its tab effect on the params object, not on initialTab', async () => {
  const src = readFileSync(join(import.meta.dirname, '../screens/TradesScreen.tsx'), 'utf8');
  assert.match(src, /tabForNavigation\(params\)/);
  assert.match(src, /\[params, espn, onChangeTab\]/);
});

test('an imported league opened on Ideas or Finder is told why Grade a trade is showing; Sleeper and Grade a trade say nothing', () => {
  assert.match(String(importedTradesNotice('ESPN', 'block')), /not available for ESPN leagues/);
  assert.match(String(importedTradesNotice('MFL', 'search')), /Grade a trade works/);
  assert.equal(importedTradesNotice('ESPN', 'make'), null);
  assert.equal(importedTradesNotice('', 'block'), null);
  assert.equal(importedTradesNotice('ESPN', null), null);
});

test('the Trades host shows the notice and no longer carries an unused tab list', () => {
  const src = readFileSync(join(import.meta.dirname, '../screens/TradesScreen.tsx'), 'utf8');
  assert.match(src, /importedTradesNotice\(/);
  assert.doesNotMatch(src, /const tabOptions/);
});

test('next-step buttons never offer an imported league a page it cannot open', () => {
  const src = readFileSync(join(import.meta.dirname, '../components/NextSteps.tsx'), 'utf8');
  assert.match(src, /espnRouteSupported\(NEXT_STEPS\[step\]\.route\) && step !== 'trade-hub' && step !== 'trade-finder'/);
  assert.match(src, /open\.map\(\(step\)/);
});
