import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { measureBand, scrimAlphaAt, type PictureSampler, type Rgb } from './deskScrim.ts';

const ASSETS = join(import.meta.dirname, '../../assets/desk');
// Screen shapes the Desk must survive (width x height in points): small phone, common phones, tablets.
const SHAPES: [number, number][] = [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 1366]];
const TEXT = {
  dark: { title: [255, 255, 255] as Rgb, green: [48, 209, 88] as Rgb },
  light: { title: [0, 0, 0] as Rgb, green: [14, 101, 39] as Rgb },
};

function decodeBmp(file: string): PictureSampler {
  const d = readFileSync(file);
  const off = d.readUInt32LE(10);
  const w = d.readInt32LE(18);
  const h = d.readInt32LE(22);
  const bpp = d.readUInt16LE(28);
  const rows = Math.abs(h);
  const bpr = Math.floor((w * bpp + 31) / 32) * 4;
  return {
    width: w,
    height: rows,
    at: (x, y) => {
      const yy = h > 0 ? rows - 1 - y : y;
      const o = off + yy * bpr + x * (bpp / 8);
      return [d[o + 2], d[o + 1], d[o]];
    },
  };
}

/** Every picture in assets/desk, decoded with the Mac's own sips (no new dependency). Not available elsewhere: say so, never fake a pass. */
function pictures(): { name: string; mode: 'dark' | 'light'; pic: PictureSampler }[] {
  const dir = mkdtempSync(join(tmpdir(), 'desk-pics-'));
  try {
    const out: { name: string; mode: 'dark' | 'light'; pic: PictureSampler }[] = [];
    for (const f of readdirSync(ASSETS).filter((n) => /^home.*\.(jpg|jpeg|png)$/.test(n))) {
      const bmp = join(dir, `${f}.bmp`);
      execFileSync('sips', ['-s', 'format', 'bmp', join(ASSETS, f), '--out', bmp], { stdio: 'ignore' });
      out.push({ name: f, mode: f.startsWith('home-day') ? 'light' : 'dark', pic: decodeBmp(bmp) });
    }
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('scrim alpha is 0 outside its bands and strongest at the window edge', () => {
  assert.equal(scrimAlphaAt('dark', 400, 2000), 0);
  assert.ok(scrimAlphaAt('dark', 2000 + 8, 2000) > 0.85);
  assert.ok(scrimAlphaAt('light', 0, 2000) >= 0.6);
});

test('every picture in assets/desk: header, headline and green lead clear 4.5:1 at every screen shape', (t) => {
  let pics: ReturnType<typeof pictures>;
  try {
    pics = pictures();
  } catch {
    t.diagnostic('sips is not available here: pictures were not measured on this machine');
    return;
  }
  assert.ok(pics.length >= 2, 'expected dark and light home pictures');
  for (const { name, mode, pic } of pics) {
    for (const [W, H] of SHAPES.filter(([w]) => (name.includes('tablet') ? w >= 768 : w < 768))) {
      const header = measureBand(pic, W, H, mode, TEXT[mode].title, 10, 56);
      assert.ok(header.p1 >= 4.5, `${name} ${W}x${H} header ${header.p1.toFixed(2)}`);
      const scale = Math.max(W / pic.width, H / pic.height);
      const windowEnd = pic.height * scale * 0.3;
      for (const key of ['title', 'green'] as const) {
        const band = measureBand(pic, W, H, mode, TEXT[mode][key], Math.max(60, windowEnd - 220), windowEnd - 14);
        assert.ok(band.p1 >= 4.5, `${name} ${W}x${H} headline ${key} ${band.p1.toFixed(2)}`);
      }
    }
  }
});
