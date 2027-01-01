import assert from 'node:assert/strict';
import test from 'node:test';

import { waiversHeaderParts, waiversHeaderValue } from './waiversHeader.ts';

test('waivers header summary', () => {
  assert.deepEqual(waiversHeaderParts({ available: 394, faabLabel: 'FAAB', faab: '$81', need: 'QB' }).map((p) => p.text), ['394 available', '$81 FAAB', 'Need QB']);
  assert.deepEqual(waiversHeaderValue('QB'), { text: 'Need QB', tone: 'warning' });
  assert.deepEqual(waiversHeaderParts({ available: null, faabLabel: 'FAAB', faab: '—', need: '—' }), []);
  assert.deepEqual(waiversHeaderValue('Covered'), { text: 'Covered', tone: 'success' });
  assert.equal(waiversHeaderValue('—'), null);
});

test('waivers header adds the roster-room part when given, and omits it when null', () => {
  const room = { label: '2 open spots', tone: 'success' as const };
  assert.deepEqual(waiversHeaderParts({ available: 10, faabLabel: 'FAAB', faab: '$81', need: 'QB', room }).map((p) => p.text), ['10 available', '$81 FAAB', 'Need QB', '2 open spots']);
  assert.deepEqual(waiversHeaderParts({ available: 10, faabLabel: 'FAAB', faab: '$81', need: 'QB', room: null }).map((p) => p.text), ['10 available', '$81 FAAB', 'Need QB']);
});
