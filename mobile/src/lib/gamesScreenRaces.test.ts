import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

const src = readFileSync(join(import.meta.dirname, '../screens/GamesScreen.tsx'), 'utf8');

test('Season Sim holds its answer by league and lens, so an old one never shows under a new one', () => {
  assert.match(src, /held\?\.key === key/);
  assert.match(src, /<WhatIf key=\{key\}/);
});

test('Season Sim reads and the pull to refresh answer go through a latest gate', () => {
  const sim = src.slice(src.indexOf('function SeasonSim('), src.indexOf('function WhatIf('));
  assert.equal((sim.match(/gate\.begin\(\)/g) ?? []).length, 2);
  assert.match(sim, /gate\.cancel\(\)/);
});

test('What-if runs are gated and the selection change retires an in-flight run', () => {
  const whatIf = src.slice(src.indexOf('function WhatIf('), src.indexOf('function Pickem('));
  assert.match(whatIf, /runGate\.begin\(\)/);
  assert.match(whatIf, /runGate\.cancel\(\)/);
  assert.match(whatIf, /setRunning\(false\)/);
});

test('an offseason action keeps a failed board read flagged, so the old filter rows never show under the new one', () => {
  const off = readFileSync(join(import.meta.dirname, '../components/SimGameOffseason.tsx'), 'utf8');
  assert.match(off, /refreshFailed: cur\.refreshFailed/);
});

test('an unavailable basketball week keeps the refresh-failed strip', () => {
  for (const file of ['BasketballScreen', 'BasketballRecapScreen']) {
    const s = readFileSync(join(import.meta.dirname, `../screens/${file}.tsx`), 'utf8');
    const block = s.slice(s.indexOf('if (!load.data)'), s.indexOf('if (!load.data)') + 700);
    assert.match(block, /load\.refreshFailed \? <RefreshFailedStrip/, file);
  }
});
