import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BACKDROP, FIELD_DRIFT, FIELD_FINE_PERIOD, FIELD_PERIOD, fieldLinePath, worstCaseBackdrop } from './appBackdrop.ts';
import { contrastRatio } from './glass.ts';

const src = readFileSync(fileURLToPath(new URL('../components/AppBackground.tsx', import.meta.url).href), 'utf8');

test('the page background is the website recipe drawn as vector art, not a photo', () => {
  assert.ok(!existsSync(fileURLToPath(new URL('../../assets/stadium-bg.jpg', import.meta.url).href)));
  assert.doesNotMatch(src, /expo-image|BlurView|blurRadius/);
  assert.match(src, /RadialGradient/);
});

test('the page background moves like the website, cheaply: UI-thread transforms, paused off-screen, still under Reduce Motion', () => {
  assert.match(src, /useSharedValue/);
  assert.match(src, /useAnimatedStyle/);
  assert.match(src, /useReducedMotion/);
  assert.match(src, /AppState/);
  assert.match(src, /NavigationContext/);
  assert.match(src, /cancelAnimation/);
  // transform and opacity only: no layout property is animated, and no JS-driver Animated API.
  assert.doesNotMatch(src, /Animated\.timing|Animated\.Value|useNativeDriver|requestAnimationFrame|setInterval/);
  const styleBlocks = src.match(/useAnimatedStyle\(\(\) => \(\{[\s\S]*?\}\)\);/g) ?? [];
  assert.ok(styleBlocks.length >= 3);
  for (const b of styleBlocks) assert.doesNotMatch(b, /\b(width|height|top|left|margin|padding)\s*:/, 'animated styles are transform only');
  // resuming never snaps: no layer is reset to 0 on start, each runs the rest of its lap from where it stopped.
  assert.doesNotMatch(src, /(field|sweep|aurora)\.value = 0;/);
  assert.match(src, /withSequence/);
  // the drift timings come from the website's keyframes.
  assert.equal(FIELD_DRIFT.auroraMs, 18000);
  assert.equal(FIELD_DRIFT.sweepMs, 9000);
  assert.ok(Math.abs(FIELD_DRIFT.fieldMs - (FIELD_PERIOD / 480) * 14000) < 1);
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
