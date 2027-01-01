import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { metricRingColor, metricToneBand } from './percentile.ts';

const colors = { warning: 'amber', premium: 'gold', success: 'green', accent: 'cyan' } as never;

test('capital ring bands match the web: under 34 amber, 34 to 66 gold, 67 and up green', () => {
  assert.equal(metricRingColor(0, colors), 'amber');
  assert.equal(metricRingColor(33, colors), 'amber');
  assert.equal(metricRingColor(34, colors), 'gold');
  assert.equal(metricRingColor(66, colors), 'gold');
  assert.equal(metricRingColor(67, colors), 'green');
  assert.equal(metricRingColor(100, colors), 'green');
  assert.equal(metricRingColor(null, colors), 'cyan');
  assert.equal(metricToneBand(undefined), '');
});

test('the web ring bands use the same cut points', () => {
  const web = readFileSync(join(import.meta.dirname, '..', '..', '..', 'web-next', 'src', 'lib', 'playerPresentation.ts'), 'utf8');
  assert.match(web, /percentile < 34\) return "low"/);
  assert.match(web, /percentile < 67\) return "mid"/);
  const screen = readFileSync(join(import.meta.dirname, '..', 'screens', 'DraftCenterScreen.tsx'), 'utf8');
  // The Draft Center numbers are now a stat strip: the percentile drives each tile's fill meter instead of a ring.
  assert.match(screen, /fill: percentile === null \? null : percentile \/ 100/);
});
