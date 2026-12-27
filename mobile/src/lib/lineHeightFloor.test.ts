import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// A style whose lineHeight is below its fontSize makes wrapped lines overlap and clips ascenders. This scans every
// flat style object in the app for that shape (explicit numbers, FS tokens, and `...typography.x` spreads that keep
// their own lineHeight under a larger fontSize override).
const FS: Record<string, number> = { caption: 12, label: 13, bodySm: 14, body: 15, bodyLg: 16, titleSm: 17, title: 20, headline: 24, display: 34, hero: 44 };
const TYPO: Record<string, [number, number]> = { display: [34, 40], title: [24, 30], heading: [20, 26], body: [16, 24], bodyMuted: [14, 20], label: [13, 16], kicker: [12, 16], caption: [12, 16], badge: [12, 16] };

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : [],
  );
}

test('no style sets a lineHeight below its fontSize', () => {
  const root = join(import.meta.dirname, '..');
  const bad: string[] = [];
  for (const file of walk(root)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\{([^{}]*)\}/g)) {
      const body = m[1];
      const fsm = body.match(/fontSize:\s*(?:FS\.(\w+)|(\d+(?:\.\d+)?))/);
      if (!fsm) continue;
      const size = fsm[1] ? FS[fsm[1]] : Number(fsm[2]);
      const lhm = body.match(/lineHeight:\s*(\d+(?:\.\d+)?)\b(?!\s*\*)/);
      const spread = body.match(/\.\.\.typography\.(\w+)/);
      const lh = lhm ? Number(lhm[1]) : spread ? TYPO[spread[1]]?.[1] : undefined;
      if (lh !== undefined && size !== undefined && lh < size) bad.push(`${file.slice(root.length)}: fontSize ${size}, lineHeight ${lh}`);
    }
  }
  assert.deepEqual(bad, []);
});
