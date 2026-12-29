// Run with: node --experimental-strip-types --test src/lib/tradeScreensOrder.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (name: string) => readFileSync(join(here, '..', 'screens', name), 'utf8');

test('Trade Hub order matches the website: hero, one filter row, free-limit note, deadline, hold, then the idea list', () => {
  const src = read('TradeHubScreen.tsx');
  const order = ['<TradeHeroCard', '<TradeHubFilters', '<FreeLimitNote', '<DeadlineCard', '<TradeHubHoldCard', 'sectionTitleNode : null'].map((m) => src.indexOf(m, src.indexOf('ListHeaderComponent')));
  assert.ok(order.every((i) => i > 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('Trade Hub keeps the posture sentence in the (i) info and draws no separate text block', () => {
  const src = read('TradeHubScreen.tsx');
  assert.ok(src.includes('tradeHubInfoLines(copy, postureSentence)'));
  assert.ok(!src.includes('postureBlock'));
  assert.ok(!src.includes('IdeaSummaryRow') || src.includes('TradeHubFilters'));
});

test('Trade Finder is three collapsible modules with the website titles, then the results', () => {
  const src = read('TradeFinderScreen.tsx');
  const order = ['FINDER_MODULE_TITLES.players', 'FINDER_MODULE_TITLES.picks', 'FINDER_MODULE_TITLES.want', 'Searching'].map((m) => src.indexOf(m, src.indexOf('<FlatList')));
  assert.ok(order.every((i) => i > 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(!src.includes("What You'd Move"));
});
