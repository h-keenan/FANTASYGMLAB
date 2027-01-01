// Run with: node --experimental-strip-types --test src/lib/simPlayerFilters.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { SIM_SORT_OPTIONS, simFilterGroups, simFilterSummary, simFilterValues, simStatusOptions } from './simGame.ts';

const positions = [
  { label: 'QB', value: 'QB' as const },
  { label: 'WR', value: 'WR' as const },
];
const groups = simFilterGroups({ positions, sorts: SIM_SORT_OPTIONS, statuses: simStatusOptions(false), defaultSort: 'projection' });

test('one Filters button holds position, show and sort; a fixed status drops the show group', () => {
  assert.deepEqual(groups.map((g) => g.id), ['pos', 'status', 'sort']);
  const waivers = simFilterGroups({ positions, sorts: SIM_SORT_OPTIONS, statuses: null, defaultSort: 'projection' });
  assert.deepEqual(waivers.map((g) => g.id), ['pos', 'sort']);
});

test('only what differs from the default is active, and it is said in words', () => {
  assert.equal(simFilterSummary(groups, simFilterValues(groups, { pos: '', status: '', sort: 'projection' })), '');
  const values = simFilterValues(groups, { pos: 'WR', status: 'available', sort: 'overall' });
  assert.deepEqual(values, { pos: ['WR'], status: ['available'], sort: ['overall'] });
  assert.equal(simFilterSummary(groups, values), 'WR, Free agents, Sort: Grade');
});
