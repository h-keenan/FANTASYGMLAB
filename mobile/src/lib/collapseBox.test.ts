// Run with: node --experimental-strip-types --test src/lib/collapseBox.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { collapseBox } from './collapseBox.ts';

const SRC = join(import.meta.dirname, '..');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));

/** Animated styles that are put on or taken off a view depending on a condition: `cond ? [a, animated] : a`, `cond && animated`. */
function conditionalAnimatedStyles(source: string): string[] {
  const names = [...source.matchAll(/const (\w+) = useAnimatedStyle\(/g)].map((m) => m[1]);
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const uses = code.replace(/const \w+ = useAnimatedStyle\(/g, '');
  // A `<` in between means a whole element is conditional, which is fine. Not `styles.name` or a `name=` prop: only the animated style itself after a `?` or `&&`.
  return names.filter((name) => new RegExp(`(\\?[^;\\n<,]*(?:\\[[^\\]\\n<]*)?|&&\\s*)(?<![.\\w])${name}\\b(?!\\s*=)`).test(uses));
}

describe('collapseBox', () => {
  it('is natural height once open, whatever was measured', () => {
    assert.deepEqual(collapseBox(1, 0), { height: 'auto', overflow: 'visible' });
    assert.deepEqual(collapseBox(1, 420), { height: 'auto', overflow: 'visible' });
  });
  it('is clipped to part of the measured height while it moves, and to nothing while closed', () => {
    assert.deepEqual(collapseBox(0.5, 400), { height: 200, overflow: 'hidden' });
    assert.deepEqual(collapseBox(0, 400), { height: 0, overflow: 'hidden' });
    assert.deepEqual(collapseBox(0.5, 0), { height: 0, overflow: 'hidden' });
  });
});

describe('animated styles stay attached (a removed one leaves its last value on the view)', () => {
  it('recognises the markup that froze expanders part-way open', () => {
    const old = "const heightAnimated = useAnimatedStyle(() => ({ height: a.value }));\nconst heightStyle =\n animating && measured !== null\n ? [heightAnimated, { overflow: 'hidden' }]\n : null;";
    assert.deepEqual(conditionalAnimatedStyles(old), ['heightAnimated']);
    assert.deepEqual(conditionalAnimatedStyles('const box = useAnimatedStyle(() => ({}));\nreturn <V style={[style, box]} />;'), []);
  });
  it('no component attaches one conditionally', () => {
    // PressableScale: `pressFeedback` is fixed per control, and its resting values are the view's own.
    const allowed = new Set(['components/PressableScale.tsx']);
    const bad = files.filter((f) => !allowed.has(f)).flatMap((f) => conditionalAnimatedStyles(readFileSync(join(SRC, f), 'utf8')).map((n) => `${f}: ${n}`));
    assert.deepEqual(bad, []);
  });
});
