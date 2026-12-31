import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { contrastRatio } from './glass.ts';
import { TAB_ICONS } from './tabIcons.ts';
import { ACCENT_BY_DESTINATION } from './destinationAccents.generated.ts';
import { accentTokenColor, topicColor, type AccentPalette } from './destinationAccent.ts';
import { TILE_TINT, TILE_TINT_NEUTRAL, TOPICS, TOPIC_FOR_ICON, TOPIC_FOR_PAGE, TOPIC_TOKEN, topicForIcon, topicToken } from './topicColors.ts';

/**
 * The topic colour map (docs/ui-patterns.md, "Topic colours"): every topic's glyph colour reaches 3:1 against the app's real
 * surfaces, bare and under its own soft tile tint, in dark AND light, read from theme.ts. Web twin: web-next/src/lib/topicColors.test.ts.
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
const mix = (fg: [number, number, number], bg: [number, number, number], pct: number): [number, number, number] => [0, 1, 2].map((i) => Math.round(fg[i] * pct + bg[i] * (1 - pct))) as [number, number, number];
const SURFACES = ['background', 'surface', 'backgroundElevated'];

test('covers every required topic', () => {
  for (const t of ['today', 'team', 'matchup', 'waivers', 'rankings', 'players', 'trades', 'plan', 'draft', 'games', 'commissioner', 'leagues', 'sim', 'news', 'social', 'account', 'pro', 'display', 'notifications', 'privacy', 'help', 'legal', 'export', 'session']) assert.ok((TOPICS as string[]).includes(t), t);
});
test('gives every destination the colour its menu row has (the generated destination accents), so they cannot drift', () => {
  for (const [id, token] of Object.entries(ACCENT_BY_DESTINATION)) {
    const topic = TOPIC_FOR_PAGE[id];
    assert.ok(topic, `${id} has a topic`);
    assert.equal(topicToken(topic), token, id);
  }
});
test('spreads the settings topics over the non-red, non-gold colours', () => {
  const settings = ['display', 'notifications', 'privacy', 'help', 'legal', 'export', 'session'] as const;
  for (const t of settings) assert.ok(!['danger', 'premium', 'warning'].includes(topicToken(t)), t);
  assert.ok(new Set(settings.map(topicToken)).size >= 4);
});
test('page and icon lookups point at real topics and real glyphs', () => {
  for (const t of [...Object.values(TOPIC_FOR_PAGE), ...Object.values(TOPIC_FOR_ICON)]) assert.ok((TOPICS as string[]).includes(t), t);
  for (const name of Object.keys(TOPIC_FOR_ICON)) assert.ok(name in TAB_ICONS, name);
  assert.equal(topicForIcon('players'), 'players');
  assert.equal(topicForIcon('nope'), undefined);
});
for (const name of ['darkColors', 'lightColors'] as const) {
  test(`${name}: every topic glyph reaches 3:1 on every surface, bare and under its own tile tint`, () => {
    const c = block(name);
    const palette = c as unknown as AccentPalette;
    for (const topic of TOPICS) {
      const hex = topicColor(palette, topic);
      assert.equal(hex, accentTokenColor(palette, TOPIC_TOKEN[topic]));
      const glyph = rgb(hex);
      for (const s of SURFACES) {
        const surface = rgb(c[s]);
        assert.ok(contrastRatio(glyph, surface) >= 3, `${name} ${topic} on ${s}: ${contrastRatio(glyph, surface).toFixed(2)}`);
        assert.ok(contrastRatio(glyph, mix(glyph, surface, TILE_TINT / 100)) >= 3, `${name} ${topic} on tinted ${s}`);
      }
    }
  });
}
for (const name of ['darkColors', 'lightColors'] as const) {
  test(`${name}: the state tones an icon tile can carry reach 3:1 under the tile tint (grey under its softer tint)`, () => {
    const c = block(name);
    for (const key of ['success', 'danger', 'warning', 'accent', 'textTertiary']) {
      const glyph = rgb(c[key]);
      const pct = key === 'textTertiary' ? TILE_TINT_NEUTRAL : TILE_TINT;
      for (const s of SURFACES) assert.ok(contrastRatio(glyph, mix(glyph, rgb(c[s]), pct / 100)) >= 3, `${name} ${key} on tinted ${s}`);
    }
  });
}
