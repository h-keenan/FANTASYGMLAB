import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { watchlistFullText } from './watchlistFull.ts';

test('the full-Watchlist sentence names the cap and the action', () => {
  assert.equal(watchlistFullText(3, 'protecting'), 'Watchlist is full (3). Remove a target before protecting another player.');
  assert.equal(watchlistFullText(undefined, 'adding'), 'Watchlist is full (limit reached). Remove a target before adding another.');
});

test('GM Plan protect, the player page and the quick view all say it through the shared sentence', () => {
  const root = join(import.meta.dirname, '..');
  const plan = readFileSync(join(root, 'screens', 'GmPlanScreen.tsx'), 'utf8');
  assert.match(plan, /err\.reason === 'at_cap'\) notify\.alert\(WATCHLIST_FULL_TITLE, watchlistFullText\(err\.cap, 'protecting'\)\)/);
  for (const file of [join('screens', 'PlayerDetailScreen.tsx'), join('components', 'PlayerLeagueActions.tsx')]) {
    assert.match(readFileSync(join(root, file), 'utf8'), /watchlistFullText\(result\.cap, 'adding'\)/);
  }
});
