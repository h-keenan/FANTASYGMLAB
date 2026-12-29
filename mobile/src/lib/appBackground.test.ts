import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { contrastRatio } from './glass.ts';

// The floor colour assets/stadium-bg-light.jpg was made with (the darkest pixel of the saved file measures the same contrast to 0.1).
const FLOOR: [number, number, number] = [0xcf, 0xe6, 0xf8];

test('light mode has its own stadium picture, not a wash over the dark one', () => {
  const src = readFileSync(fileURLToPath(new URL('../components/AppBackground.tsx', import.meta.url).href), 'utf8');
  assert.ok(existsSync(fileURLToPath(new URL('../../assets/stadium-bg-light.jpg', import.meta.url).href)));
  assert.match(src, /isDark \? STADIUM : STADIUM_LIGHT/);
});

test('text stays readable straight on the darkest part of the light stadium', () => {
  for (const [name, ink] of [['primary', [0x10, 0x18, 0x20]], ['secondary', [0x34, 0x42, 0x4d]], ['muted', [0x4f, 0x68, 0x78]], ['accent', [0x00, 0x50, 0x5f]]] as const) {
    assert.ok(contrastRatio([...ink], FLOOR) >= 4.5, name);
  }
});
