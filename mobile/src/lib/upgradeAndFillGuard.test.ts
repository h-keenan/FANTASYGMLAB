import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { contrastRatio } from './glass.ts';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
const files = walk(resolve(process.cwd(), 'src'));

// accentSoft is a text/icon colour (it clears 4.5:1 as text on the page and card). As a fill it is a solid cyan block
// that no body-text colour can sit on (the Waivers "why this cut" chips read as blank pills). Fills use accentMuted.
test('no style paints accentSoft as a background', () => {
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /backgroundColor:[^,\n}]*accentSoft/, `${f} uses accentSoft as a fill`);
  }
});

test('primary text on the accent tint (the swap-reason chip fill) clears 4.5:1 in dark and light', () => {
  const theme = readFileSync(resolve(process.cwd(), 'src/theme.ts'), 'utf8');
  for (const name of ['darkColors', 'lightColors']) {
    const start = theme.indexOf(`const ${name} = {`);
    const body = theme.slice(start, theme.indexOf('\n};', start));
    const hex = (k: string) => body.match(new RegExp(`^\\s{2}${k}:\\s*'(#[0-9a-fA-F]{6})'`, 'm'))![1];
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
    const tint = body.match(/^\s{2}accentMuted:\s*'rgba\((\d+),(\d+),(\d+),([\d.]+)\)'/m)!;
    const a = Number(tint[4]);
    for (const s of ['background', 'surface']) {
      const base = rgb(hex(s));
      const fill = [0, 1, 2].map((i) => Math.round(Number(tint[i + 1]) * a + base[i] * (1 - a))) as [number, number, number];
      assert.ok(contrastRatio(rgb(hex('textPrimary')), fill) >= 4.5, `${name} textPrimary on accentMuted over ${s}`);
    }
  }
  const chip = readFileSync(resolve(process.cwd(), 'src/components/SuggestedDrop.tsx'), 'utf8');
  assert.match(chip, /reasonChipText: \{[^}]*color: colors\.textPrimary/);
});

// Anything in a pop-up that leaves for the Paywall closes the pop-ups first (lib/afterOverlays.ts). A bare navigate pushes
// the Paywall under the open Modal. Shared components can render inside pop-ups, so they all go through closeOverlaysThen.
test('components never navigate to the Paywall outside closeOverlaysThen', () => {
  for (const f of files.filter((p) => p.includes('/src/components/'))) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/navigation\.navigate\('Paywall'\)/g)) {
      const before = src.slice(Math.max(0, m.index! - 40), m.index!);
      assert.match(before, /closeOverlaysThen\(\(\) => $/, `${f}: navigate('Paywall') must be inside closeOverlaysThen`);
    }
  }
});

test('the prospect sheet upgrade buttons close the pop-up first', () => {
  const src = readFileSync(resolve(process.cwd(), 'src/components/ProspectSheet.tsx'), 'utf8');
  assert.equal((src.match(/closeOverlaysThen\(\(\) => navigation\.navigate\('Paywall'\)\)/g) ?? []).length, 2);
});
