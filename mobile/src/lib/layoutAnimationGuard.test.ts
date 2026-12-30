import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// LayoutAnimation.configureNext only affects the NEXT layout pass. Armed from an effect, the change it was meant for has already been
// drawn and it animates whatever unrelated layout moves next (a marker that snaps, then a card that glides for no reason). It must be
// called before the state change (an event handler) or during the render that carries the change.

const SRC = fileURLToPath(new URL('..', import.meta.url).href);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.tsx?$/.test(name) && !/\.test\.ts$/.test(name) ? [full] : [];
  });
}

test('no layout animation is armed from inside an effect', () => {
  const bad: string[] = [];
  for (const file of files(SRC)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/animateRowExpand\(\)|LayoutAnimation\.configureNext\(/.test(line) || /^\s*(export )?function|^\s*\/\//.test(line)) return;
      const before = lines.slice(Math.max(0, i - 3), i).join('\n');
      if (/useEffect\(|useLayoutEffect\(/.test(before)) bad.push(`${file.slice(SRC.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

// The same applies to a render that may be discarded: nothing arms a layout animation while rendering. The fairness marker glides with
// Reanimated instead, and the remaining arming sites do it from an event handler only when the state really changes.
test('the fairness marker is animated by Reanimated, not armed in render', () => {
  const src = readFileSync(join(SRC, 'components/FairnessMeterRow.tsx'), 'utf8');
  assert.ok(!/animateRowExpand|configureNext/.test(src));
  assert.match(src, /useAnimatedStyle/);
});

test('arming sites skip a change that is not one', () => {
  assert.match(readFileSync(join(SRC, 'components/TradeScale.tsx'), 'utf8'), /if \(v === tweaking\) return;/);
  assert.match(readFileSync(join(SRC, 'components/PlayerQuickViewSheet.tsx'), 'utf8'), /if \(next === snap\) return;/);
});
