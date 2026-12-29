import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { blockContrast, TEAM_BLOCK_COLORS, teamBlockInk } from './teamBlockColors.ts';

// The team-coloured card header (HeroCard; the player header only keeps a thin team-colour edge) puts everything on the team colour in the ONE ink the colour was proven against:
// the name, the facts line, the tier line, the tile numbers and labels, and the tile hairlines (drawn in ink, no fill, so no blend
// changes the contrast). The position tag turns inside out: ink fill, team-colour text. Both are the same two colours, so the ratio is
// the ink-on-block ratio. Team colours do not change between light and dark, so one pass covers both modes.

const TEAMS = Object.keys(TEAM_BLOCK_COLORS);

test('all 32 team colours are covered', () => {
  assert.equal(TEAMS.length, 32);
});

test('header text (ink on the team colour) is at least 4.5:1 on all 32 teams', () => {
  for (const team of TEAMS) {
    const block = TEAM_BLOCK_COLORS[team];
    assert.ok(blockContrast(teamBlockInk(block), block) >= 4.5, `${team} ${block}`);
  }
});

test('the inside-out position tag (team-colour text on an ink fill) is at least 4.5:1 on all 32 teams', () => {
  for (const team of TEAMS) {
    const block = TEAM_BLOCK_COLORS[team];
    const ink = teamBlockInk(block);
    assert.ok(blockContrast(block, ink) >= 4.5, `${team} tag ${block} on ${ink}`);
  }
});

test('the player header carries the team colour only as a thin edge, never as a fill behind text', () => {
  const read = (f: string) => readFileSync(fileURLToPath(new URL(`../components/${f}`, import.meta.url).href), 'utf8');
  const hero = read('PlayerHero.tsx');
  assert.doesNotMatch(hero, /teamBlockInk/);
  assert.match(hero, /accentEdge/);
  assert.match(hero, /accentEdge: \{[^}]*width: 4/);
  const badge = read('PositionBadge.tsx');
  assert.match(badge, /fill: ink, border: ink, text: blockColor/);
});
