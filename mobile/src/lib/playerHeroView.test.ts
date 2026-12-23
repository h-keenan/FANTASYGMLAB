import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bioRows, HERO_PHOTO_SIZE, HERO_TILE_CAPTIONS, heroRankLine, leagueActionLayout } from './playerHeroView.ts';

test('photo is small and captions are sentence case', () => {
  assert.equal(HERO_PHOTO_SIZE, 96);
  for (const caption of Object.values(HERO_TILE_CAPTIONS)) assert.notEqual(caption, caption.toUpperCase());
});

test('rank line drops missing parts', () => {
  assert.equal(heroRankLine({ position: 'rb', overallRank: 12, positionRank: 4 }), 'Overall #12 · RB4');
  assert.equal(heroRankLine({ position: 'RB', positionRank: 4 }), 'RB4');
  assert.equal(heroRankLine({}), '');
});

test('bio lists only the facts that have a value, in order', () => {
  const rows = bioRows({ years_in_league: '5 years', draft_capital: '', college: 'LSU', height: "6'0\"", weight: null, bye_week: 'Week 12', contract_status: undefined });
  assert.deepEqual(rows, [
    { label: 'Experience', value: '5 years' },
    { label: 'College', value: 'LSU' },
    { label: 'Height', value: "6'0\"" },
    { label: 'Bye week', value: 'Week 12' },
  ]);
});

test('one primary league action, never the Watchlist toggle', () => {
  assert.deepEqual(leagueActionLayout(['build_offer', 'add_to_trade', 'watch']), { primary: 'build_offer', secondary: ['add_to_trade', 'watch'] });
  assert.deepEqual(leagueActionLayout(['find_trades']), { primary: 'find_trades', secondary: [] });
  assert.deepEqual(leagueActionLayout(['watch']), { primary: null, secondary: ['watch'] });
  assert.deepEqual(leagueActionLayout([]), { primary: null, secondary: [] });
});
