import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The tiles in one row must put value, label and note on the same lines whatever sits inside (a ring, a help mark, a wrapped label).
// That only holds with FIXED slot heights (a minimum lets a taller child push its own tile out of line) and no auto-shrinking text
// (adjustsFontSizeToFit re-measures the glyphs and shifts the baseline of one tile only).

const read = (f: string) => readFileSync(fileURLToPath(new URL(`../components/${f}`, import.meta.url).href), 'utf8');

test('the shared stat tile fixes its value slot and label row heights', () => {
  const src = read('StatTiles.tsx');
  assert.match(src, /valueSlot: \{ height: \d+/);
  assert.match(src, /labelRow: \{[^}]*height: 16/);
  assert.doesNotMatch(src, /valueSlot: \{ minHeight/);
  assert.doesNotMatch(src, /adjustsFontSizeToFit/);
});

test('the player header tiles use the same fixed slots and never auto-shrink', () => {
  const src = read('PlayerHero.tsx');
  assert.match(src, /function headerSlot[\s\S]*\{ height: \d+ \}/);
  // Every tile takes its value slot from headerSlot: a second, differently sized slot is what put one tile out of line.
  assert.equal((src.match(/\.valueSlot/g) ?? []).length, (src.match(/tile\.valueSlot|base\.valueSlot/g) ?? []).length);
  assert.doesNotMatch(src, /tileBase\.valueSlot/);
  assert.match(src, /captionRow: \{[^}]*height: 16/);
  assert.doesNotMatch(src, /adjustsFontSizeToFit/);
});

test('an amount keeps its unit on one line', async () => {
  // Source check: the helper exists and CompactModule uses it for every summary part.
  const src = read('CompactModule.tsx');
  assert.match(src, /export function keepUnits/);
  assert.match(src, /keepUnits\(part\.text\)/);
});
