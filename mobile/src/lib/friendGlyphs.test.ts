import test from 'node:test';
import assert from 'node:assert/strict';

import { FRIEND_GLYPHS, FRIEND_GLYPH_NAMES } from './friendGlyphs.ts';

test('every glyph name has path data made only of valid path characters', () => {
  for (const name of FRIEND_GLYPH_NAMES) {
    const paths = FRIEND_GLYPHS[name];
    assert.ok(paths.length > 0, name);
    for (const d of paths) {
      assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9.\s,-]+$/, `${name}: ${d}`);
      assert.ok(d.startsWith('M') || d.startsWith('m'), `${name} starts with a move`);
    }
  }
});

test('there is a glyph for each sport and each way to play', () => {
  for (const name of ['football', 'basketball', 'baseball', 'hockey', 'people', 'ticket', 'practice', 'link', 'shield']) {
    assert.ok((FRIEND_GLYPH_NAMES as readonly string[]).includes(name), name);
  }
});
