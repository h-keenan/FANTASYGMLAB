import test from 'node:test';
import assert from 'node:assert/strict';

import { connectSummary } from './connectResults.ts';

test('all added says nothing', () => {
  assert.equal(connectSummary([{ name: 'A', outcome: 'saved' }, { name: 'B', outcome: 'saved' }]), null);
});
test('names what was added, what hit the plan limit and what failed', () => {
  const text = connectSummary([
    { name: 'A', outcome: 'saved' },
    { name: 'B', outcome: 'at_cap' },
    { name: 'C', outcome: 'failed' },
  ]);
  assert.match(text ?? '', /Connected 1 of 3\./);
  assert.match(text ?? '', /Not added \(plan limit\): B\. Free includes 1 league/);
  assert.match(text ?? '', /Could not save: C\./);
});
