// Run with: node --experimental-strip-types --test src/lib/teamHelmet.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { TEAM_BLOCK_COLORS } from './teamBlockColors.ts';
import { TEAM_TRIM_COLORS, teamHelmetColors } from './teamHelmet.ts';

test('every team has a helmet with two different colours', () => {
  assert.deepEqual(Object.keys(TEAM_TRIM_COLORS).sort(), Object.keys(TEAM_BLOCK_COLORS).sort());
  for (const code of Object.keys(TEAM_BLOCK_COLORS)) {
    const c = teamHelmetColors(code);
    assert.ok(c && /^#[0-9a-f]{6}$/.test(c.trim) && c.trim !== c.shell, code);
  }
});

test('other spellings of a team get the same helmet, an unknown team none', () => {
  assert.equal(teamHelmetColors('jac')?.code, 'JAX');
  assert.equal(teamHelmetColors('WSH')?.code, 'WAS');
  assert.equal(teamHelmetColors('XYZ'), null);
  assert.equal(teamHelmetColors(null), null);
});
