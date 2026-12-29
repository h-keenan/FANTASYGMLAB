import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// adjustsFontSizeToFit / minimumFontScale re-measure the glyphs after layout. Inside a tile, row or any flex parent on iOS they collapsed
// scores to a few points in a live build and moved one tile's baseline. The safe pattern is a fixed size (FS token) with wrapping or a
// shorter string, never auto-shrink. This guard has no baseline: it is zero and stays zero.
const SRC = fileURLToPath(new URL('..', import.meta.url).href);
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

test('no text auto-shrinks', () => {
  const offenders = walk(SRC).filter((f) => /adjustsFontSizeToFit|minimumFontScale/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(SRC.length));
  assert.deepEqual(offenders, []);
});
