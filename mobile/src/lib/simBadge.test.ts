// Run with: node --experimental-strip-types --test src/lib/simBadge.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BADGE_FALLBACK, BADGE_SYMBOLS, badgeLook, badgeSymbol } from './simBadge.ts';

function serverKeys(): string[] {
  const py = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../modules/sim/game_achievements.py'), 'utf8');
  const keys = new Set<string>();
  for (const m of py.matchAll(/_(?:item|ladder)\(\s*"([a-z_]+)"/g)) keys.add(m[1]);
  for (const m of py.matchAll(/\(\s*"[wl]"\s*,\s*[A-Z_]+\s*,\s*"([a-z_]+)"/g)) keys.add(m[1]);
  for (const m of py.matchAll(/nxt\s*=\s*"([a-z_]+)"\s+if\s+defending\s*>=\s*2\s+else\s+"([a-z_]+)"/g)) {
    keys.add(m[1]);
    keys.add(m[2]);
  }
  return [...keys].sort();
}

test('every achievement key the server can send has its own symbol', () => {
  const keys = serverKeys();
  assert.ok(keys.length >= 29);
  assert.deepEqual(keys.filter((k) => !(k in BADGE_SYMBOLS)), []);
});

test('numbers where the number is the point; an unknown key is a plain trophy', () => {
  assert.deepEqual(badgeSymbol({ key: 'back_to_back' }), { kind: 'number', text: '2×' });
  assert.deepEqual(badgeSymbol({ key: 'win_streak', detail: '8 wins in a row (through week 9).' }), { kind: 'number', text: 'W8' });
  assert.equal(badgeSymbol({ key: 'brand_new_badge' }), BADGE_FALLBACK);
  assert.equal(badgeSymbol(null), BADGE_FALLBACK);
});

test('fill by rarity: bad is neutral, locked is an outline', () => {
  assert.equal(badgeLook({ rarity: 'epic', tone: 'good', unlocked: true }).tone, 'epic');
  assert.equal(badgeLook({ rarity: 'rare', tone: 'good', unlocked: true }).tone, 'rare');
  assert.equal(badgeLook({ rarity: 'rare', tone: 'bad', unlocked: true }).tone, 'neutral');
  assert.equal(badgeLook({ rarity: 'epic', tone: 'good', unlocked: false }).tone, 'locked');
});
