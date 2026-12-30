import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../screens/GamesScreen.tsx', import.meta.url), 'utf8');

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
