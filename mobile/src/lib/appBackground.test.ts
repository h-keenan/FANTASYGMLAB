import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BACKDROP, FIELD_FINE_PERIOD, FIELD_PERIOD, fieldLinePath, worstCaseBackdrop } from './appBackdrop.ts';
import { contrastRatio } from './glass.ts';

const src = readFileSync(fileURLToPath(new URL('../components/AppBackground.tsx', import.meta.url).href), 'utf8');

test('the page background is the website recipe drawn as vector art, not a photo', () => {
  assert.ok(!existsSync(fileURLToPath(new URL('../../assets/stadium-bg.jpg', import.meta.url).href)));
  assert.doesNotMatch(src, /expo-image|BlurView|blurRadius/);
  assert.match(src, /RadialGradient/);
  assert.doesNotMatch(src, /reanimated|Animated|useSharedValue/, 'the background is one static drawing: no animation to cost frames');
});

test('the field lines repeat seamlessly: fine period divides the coarse period', () => {
  assert.equal(FIELD_PERIOD / FIELD_FINE_PERIOD, 4);
  assert.ok(fieldLinePath(402, 874, FIELD_PERIOD).split('M').length > 8);
});

test('text stays readable on the strongest aurora in both themes', () => {
  const dark = worstCaseBackdrop(BACKDROP.dark);
  const light = worstCaseBackdrop(BACKDROP.light);
  for (const [name, ink] of [['primary', [0xf7, 0xf8, 0xfa]], ['secondary', [0xe5, 0xe7, 0xeb]], ['muted', [0xa8, 0xad, 0xb7]]] as const) {
    assert.ok(contrastRatio([...ink], dark) >= 4.5, `dark ${name}`);
  }
  for (const [name, ink] of [['primary', [0x10, 0x18, 0x20]], ['secondary', [0x34, 0x42, 0x4d]], ['accent', [0x00, 0x50, 0x5f]]] as const) {
    assert.ok(contrastRatio([...ink], light) >= 4.5, `light ${name}`);
  }
});
