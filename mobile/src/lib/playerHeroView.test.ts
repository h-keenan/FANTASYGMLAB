import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HERO_PHOTO_SIZE, HERO_TILE_CAPTIONS, heroRankLine } from './playerHeroView.ts';

test('photo is small and captions are sentence case', () => {
  assert.equal(HERO_PHOTO_SIZE, 96);
  for (const caption of Object.values(HERO_TILE_CAPTIONS)) assert.notEqual(caption, caption.toUpperCase());
});

test('rank line drops missing parts', () => {
  assert.equal(heroRankLine({ position: 'rb', overallRank: 12, positionRank: 4 }), 'Overall #12 · RB4');
  assert.equal(heroRankLine({ position: 'RB', positionRank: 4 }), 'RB4');
  assert.equal(heroRankLine({}), '');
});
