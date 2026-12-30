import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { dashboardTradeIdeaCount, tradeIdeaDot } from './tradeIdeaDot.ts';

test('the live idea count is the trade-shaped Priority items of the cached Today read', () => {
  const trade = { category: 'top_priority', presentation: { trade_package: {} } };
  assert.equal(dashboardTradeIdeaCount({ items: [trade, trade, { category: 'watch', presentation: { trade_package: {} } }, { category: 'top_priority' }] }), 2);
  assert.equal(dashboardTradeIdeaCount({ items: [trade], quiet: true }), 0);
  assert.equal(dashboardTradeIdeaCount(undefined), null);
});

test('the glyph shows only for a known count above what was seen', () => {
  assert.equal(tradeIdeaDot(3, 1), true);
  assert.equal(tradeIdeaDot(2, 2), false);
  assert.equal(tradeIdeaDot(null, 0), false);
});

test('opening the menu starts no trade-idea read and no per-open saved-leagues read', () => {
  const orb = readFileSync(join(import.meta.dirname, '../components/GmOrb.tsx'), 'utf8');
  assert.doesNotMatch(orb, /getTradeHubIdeas/);
  assert.doesNotMatch(orb, /from\('saved_leagues'\)/);
  assert.match(orb, /useSavedLeagues\(/);
});

test('one saved-leagues read is shared by every league switcher', () => {
  const sw = readFileSync(join(import.meta.dirname, '../components/LeagueSwitcherHeaderButton.tsx'), 'utf8');
  assert.doesNotMatch(sw, /from\('saved_leagues'\)/);
  assert.match(sw, /useSavedLeagues\(/);
});
