import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contrastRatio, darkGlass, lightGlass, parseRgba } from './glass.ts';
import { LOOK } from './look.ts';

// The "Apple dark" look (2026-12-27): surfaces are solid grey. If someone brings frosted glass back, they change lib/look.ts and these
// tokens together, and this test is the one that has to be updated with them.
test('the look is solid surfaces on a plain background', () => {
  assert.equal(LOOK.surface, 'solid');
  assert.equal(LOOK.background, 'plain');
});

for (const [name, tokens] of [
  ['dark', darkGlass],
  ['light', lightGlass],
] as const) {
  test(`${name} surface tokens are solid colors, with no highlight, sheen, shade or glow`, () => {
    for (const key of ['glass', 'glassInset', 'glassBorder', 'glassDivider', 'glassInput', 'glassInputBorder', 'sheetBacking'] as const) {
      assert.match(tokens[key], /^#[0-9a-f]{6}$/i, `${name} ${key} must be an opaque hex`);
    }
    for (const key of ['glassHighlight', 'glassSpecular', 'glassShade', 'glassSheen'] as const) {
      assert.equal(parseRgba(tokens[key]).a, 0, `${name} ${key} must be fully transparent`);
    }
    assert.equal(tokens.glassGlowShadow, 'transparent');
  });
}

test('text stays AA-readable on the card and the nested tile in both modes', () => {
  const dark = { card: darkGlass.glass, tile: darkGlass.glassInset, text: ['#ffffff', '#aeaeb2', '#98989f'] };
  const light = { card: lightGlass.glass, tile: lightGlass.glassInset, text: ['#000000', '#48484a', '#5a5a5e'] };
  for (const { card, tile, text } of [dark, light]) {
    for (const bg of [card, tile]) {
      const b = parseInt(bg.slice(1), 16);
      for (const t of text) {
        const n = parseInt(t.slice(1), 16);
        assert.ok(contrastRatio([(n >> 16) & 255, (n >> 8) & 255, n & 255], [(b >> 16) & 255, (b >> 8) & 255, b & 255]) >= 4.5, `${t} on ${bg}`);
      }
    }
  }
});

test('primary button ink clears AA on the accent fill in both modes', () => {
  assert.equal(lightGlass.btnPrimaryInk, darkGlass.btnPrimaryInk);
  assert.ok(contrastRatio([255, 255, 255], [0x00, 0x71, 0xe3]) >= 4.5, 'dark accent fill');
  assert.ok(contrastRatio([255, 255, 255], [0x00, 0x66, 0xcc]) >= 4.5, 'light accent fill');
});
