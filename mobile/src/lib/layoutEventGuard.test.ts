import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []));

// React Native recycles events: nativeEvent is null by the time a queued state updater runs, and reading it there throws during
// render, which takes the whole app to "Something went wrong" (player quick view, build 68). Read the value first.
test('no state updater reads e.nativeEvent', () => {
  const bad: string[] = [];
  for (const f of files(root)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/\bset[A-Z]\w*\(\s*\(?\w*\)?\s*=>/g)) {
      let depth = 0;
      let end = s.indexOf('(', m.index);
      const start = end;
      for (; end < s.length; end += 1) {
        if (s[end] === '(') depth += 1;
        else if (s[end] === ')' && (depth -= 1) === 0) break;
      }
      if (s.slice(start, end).includes('nativeEvent')) bad.push(f.slice(root.length));
    }
  }
  assert.deepEqual(bad, []);
});
