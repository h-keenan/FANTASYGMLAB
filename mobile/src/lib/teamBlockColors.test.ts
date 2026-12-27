import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NFL_TEAMS } from './onboardingFlow.ts';
import { TEAM_BLOCK_COLORS, blockContrast, teamBlockColor, teamBlockInk } from './teamBlockColors.ts';

test('covers all 32 teams', () => {
  assert.equal(NFL_TEAMS.length, 32);
  for (const t of NFL_TEAMS) assert.match(teamBlockColor(t.code) ?? '', /^#[0-9a-f]{6}$/, t.code);
});

test('text on every team colour clears 4.5:1', () => {
  for (const [code, color] of Object.entries(TEAM_BLOCK_COLORS)) {
    assert.ok(blockContrast(teamBlockInk(color), color) >= 4.5, code);
  }
});

test('other spellings resolve, unknown is null', () => {
  assert.equal(teamBlockColor('jac'), TEAM_BLOCK_COLORS.JAX);
  assert.equal(teamBlockColor('FA'), null);
});
