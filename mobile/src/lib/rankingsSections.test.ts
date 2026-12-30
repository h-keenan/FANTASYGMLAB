// Run with: node --experimental-strip-types --test src/lib/rankingsSections.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const teams = readFileSync(join(here, '..', 'screens', 'TeamsScreen.tsx'), 'utf8');

test('Rankings has no separate Playoff Odds pane: it is an inline section the deep links scroll to', () => {
  assert.ok(!teams.includes('PlayoffOddsPanel'));
  assert.ok(!teams.includes('Back to Rankings'));
  assert.ok(teams.includes("initialTab === 'playoff'"));
  assert.ok(teams.includes('listRef.current?.scrollTo('));
});

test('the five boards follow Playoff Odds in the footer, in the website order, and a metric deep link opens its board', () => {
  const odds = teams.indexOf('<PlayoffOddsSection');
  const boards = teams.indexOf('RANK_BOARD_ORDER.map');
  const more = teams.indexOf('<LeagueMore');
  assert.ok(odds > 0 && odds < boards && boards < more);
  assert.ok(teams.includes('forceOpen={target === board}'));
  assert.ok(!teams.includes('Rank by'));
});
