// Guard: green TEXT uses colors.successText (explicit dark and light values), never the fill-only colors.successFill.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';


function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('successText clears 4.5:1 on the page in both themes', () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '../theme.ts'), 'utf8');
  const dark = src.indexOf('const darkColors');
  for (const [name, from] of [['dark', dark], ['light', src.indexOf('const lightColors')]] as const) {
    const block = src.slice(from);
    const bg = /\n  background: '(#[0-9a-fA-F]{6})'/.exec(block)?.[1];
    const text = /\n  successText: '(#[0-9a-fA-F]{6})'/.exec(block)?.[1];
    assert.ok(bg && text, `${name} tokens found`);
    assert.ok(ratio(text, bg) >= 4.5, `${name}: ${text} on ${bg}`);
  }
});

test('successFill is never used as a text colour', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && e.name !== 'theme.ts' && !e.name.endsWith('.test.ts')) {
        fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (!line.includes('successFill')) return;
          // allowed on fill-ish properties only
          if (/(backgroundColor|borderColor|\bbg\b)[^,]*successFill|successFill\}[0-9A-Fa-f]{2}/.test(line) || /(case 'success'|dotColor)/.test(line)) return;
          if (/\bcolor\s*[:=]|ternary|\? colors\.successFill/.test(line)) bad.push(`${path.relative(root, p)}:${i + 1}`);
        });
      }
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
});
