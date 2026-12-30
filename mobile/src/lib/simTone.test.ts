import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { SIM_COLD_TONE, SIM_HOT_TONE, SIM_NEGATIVE_TONE } from './simTone.ts';

test('non-injury negatives are amber, a hot streak is positive, a cold one is the accent', () => {
  assert.equal(SIM_NEGATIVE_TONE, 'warning');
  assert.equal(SIM_HOT_TONE, 'success');
  assert.equal(SIM_COLD_TONE, 'accent');
});

// Red stays for injuries and destructive actions: in these Sim pure libs a "danger" tone may only sit on an injury or out line.
test('the Sim summary libs use red only for injuries', () => {
  const offenders: string[] = [];
  for (const file of ['simDraft.ts', 'simLeagueRosters.ts', 'simOffseasonSummary.ts']) {
    readFileSync(join(import.meta.dirname, file), 'utf8').split('\n').forEach((line, i) => {
      if (/["']danger["']/.test(line) && !/out|injur|\bIR\b/i.test(line)) offenders.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
