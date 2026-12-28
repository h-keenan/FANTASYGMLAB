import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GAME_TINT_ALPHA, tint } from './deskView.ts';
import { contrastRatio } from './glass.ts';
import { TEAM_COLORS } from './teamColors.ts';

/** Game cards are dark in both themes (team color over #15161a), so their text must clear 4.5:1 for every team. */
function blended(team: string): [number, number, number] {
  const m = tint(TEAM_COLORS[team], GAME_TINT_ALPHA).match(/hsla\((\d+), (\d+)%, (\d+)%, ([\d.]+)\)/);
  assert.ok(m, team);
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const base = [21, 22, 26];
  return [f(0), f(8), f(4)].map((x, i) => Math.round(x * 255 * GAME_TINT_ALPHA + base[i] * (1 - GAME_TINT_ALPHA))) as [number, number, number];
}

test('game card text clears 4.5:1 over every team color (white, light grey status, live clock blue)', () => {
  for (const team of Object.keys(TEAM_COLORS)) {
    const bg = blended(team);
    assert.ok(contrastRatio(bg, [255, 255, 255]) >= 4.5, `${team} white`);
    assert.ok(contrastRatio(bg, [209, 209, 214]) >= 4.5, `${team} status`);
    assert.ok(contrastRatio(bg, [142, 197, 255]) >= 4.5, `${team} live`);
  }
});

test('the dark and light Desk panels carry the theme text colors at 4.5:1 or more', () => {
  const darkPanel: [number, number, number] = [20, 21, 26];
  const lightPanel: [number, number, number] = [253, 250, 247];
  assert.ok(contrastRatio(darkPanel, [255, 255, 255]) >= 4.5);
  assert.ok(contrastRatio(darkPanel, [48, 209, 88]) >= 4.5); // success on a dark panel
  assert.ok(contrastRatio(lightPanel, [0, 0, 0]) >= 4.5);
  assert.ok(contrastRatio(lightPanel, [72, 72, 74]) >= 4.5); // textSecondary
  assert.ok(contrastRatio(lightPanel, [27, 127, 55]) >= 4.5); // success on a light panel
  assert.ok(contrastRatio(lightPanel, [10, 93, 184]) >= 4.5); // live clock on a light panel
});
