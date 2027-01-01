// Run with: node --experimental-strip-types --test src/lib/playerMetaFit.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMetaWidth, fitMetaParts, metaPartsFromLine, type MetaPart } from './playerMetaFit.ts';

const parts: MetaPart[] = [
  { key: 'team', text: 'BAL' },
  { key: 'age', text: 'Age 26' },
  { key: 'bye', text: 'Bye 13' },
  { key: 'proj', text: 'PROJ 17.8' },
];
const keys = (p: MetaPart[]) => p.map((x) => x.key);

test('drops age, then team, then bye; never PROJ', () => {
  assert.deepEqual(keys(fitMetaParts(parts, 400)), ['team', 'age', 'bye', 'proj']);
  assert.deepEqual(keys(fitMetaParts(parts, estimateMetaWidth(parts, 12) - 1)), ['team', 'bye', 'proj']);
  assert.deepEqual(keys(fitMetaParts(parts, 10)), ['proj']);
});
test('a bye that is soon stays', () => {
  const soon = parts.map((p) => (p.key === 'bye' ? { ...p, tone: 'warning' } : p));
  assert.deepEqual(keys(fitMetaParts(soon, 10)), ['bye', 'proj']);
});
test('a ready-made line becomes parts: position first and never twice, a numbered slot is one word', () => {
  const read = (p: MetaPart[]) => p.map((x) => x.text).join(' | ');
  assert.equal(read(metaPartsFromLine('WR', 'WR · DEN · Strong Opportunity')), 'WR | DEN | Strong Opportunity');
  assert.equal(read(metaPartsFromLine('RB', 'MIN', 'FLEX')), 'FLEX | RB | MIN');
  assert.equal(read(metaPartsFromLine('RB', 'MIN', 'RB1')), 'RB1 | MIN');
  assert.equal(read(metaPartsFromLine('QB', null)), 'QB');
  assert.deepEqual(keys(fitMetaParts(metaPartsFromLine('WR', 'DEN · Strong Opportunity'), 10)), ['pos', 'm0', 'detail1']);
});
