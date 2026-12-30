import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { contrastRatio } from './glass.ts';

/**
 * The text-contrast gate for the combined palette (founder decisions 2026-12-27 and 2026-12-28): every text color clears 4.5:1 on every surface it
 * is allowed on, in dark AND light. theme.ts imports react-native, so it is read as text. The web twin is
 * web-next/src/lib/contrast.test.ts over globals.css, and webTokenSync.test.ts pins the two palettes to each other.
 */
const theme = readFileSync(resolve(process.cwd(), 'src/theme.ts'), 'utf8');

function block(name: 'darkColors' | 'lightColors'): Record<string, string> {
  const start = theme.indexOf(`const ${name} = {`);
  const body = theme.slice(start, theme.indexOf('\n};', start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/^\s{2}(\w+):\s*'([^']+)'/gm)) out[m[1]] = m[2];
  return out;
}
const rgb = (hex: string): [number, number, number] => {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `${hex} must be a 6-digit hex`);
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const TEXT = ['textPrimary', 'textSecondary', 'textTertiary'];
const SURFACES = ['background', 'surface', 'backgroundElevated'];
// Colors used as text or icons on the page and on a card (not on every nested tile).
const SEMANTIC = ['accent', 'success', 'money', 'danger', 'warning', 'injury', 'injuryQuestionable'];

for (const name of ['darkColors', 'lightColors'] as const) {
  const c = block(name);
  test(`${name}: body text clears 4.5:1 on the page, the card and the nested tile`, () => {
    for (const t of TEXT) for (const s of SURFACES) assert.ok(contrastRatio(rgb(c[t]), rgb(c[s])) >= 4.5, `${t} on ${s}: ${contrastRatio(rgb(c[t]), rgb(c[s])).toFixed(2)}`);
  });
  test(`${name}: accent, green, red and yellow text clear 4.5:1 on the page and the card`, () => {
    for (const t of SEMANTIC) for (const s of ['background', 'surface']) assert.ok(contrastRatio(rgb(c[t]), rgb(c[s])) >= 4.5, `${t} on ${s}: ${contrastRatio(rgb(c[t]), rgb(c[s])).toFixed(2)}`);
  });
  if (name === 'darkColors') {
    test('darkColors: the lighter accent text variant clears 4.5:1 on the nested tile too', () => {
      assert.ok(contrastRatio(rgb(c.accentSoft), rgb(c.backgroundElevated)) >= 4.5);
    });
  }
  test(`${name}: the soft accent text variant clears 4.5:1 on the page and the card`, () => {
    for (const s of ['background', 'surface']) assert.ok(contrastRatio(rgb(c.accentSoft), rgb(c[s])) >= 4.5, `accentSoft on ${s}`);
  });
  test(`${name}: ink on a filled accent button clears 4.5:1`, () => {
    assert.ok(contrastRatio(rgb(c.onAccent), rgb(c.accentStrong)) >= 4.5);
  });
  test(`${name}: white label on the red Delete button clears 4.5:1`, () => {
    assert.ok(contrastRatio(rgb(c.onDanger), rgb(c.dangerStrong)) >= 4.5);
  });
}
