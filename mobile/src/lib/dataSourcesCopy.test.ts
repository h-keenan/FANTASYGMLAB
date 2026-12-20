import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATA_SOURCES_COPY } from './dataSourcesCopy.ts';

test('every data source row has a label and a cadence', () => {
  for (const row of DATA_SOURCES_COPY.rows) {
    assert.ok(row.label.length > 0);
    assert.ok(row.cadence.length > 0);
  }
});

test('data sources copy has no dashes used as punctuation', () => {
  assert.doesNotMatch(JSON.stringify(DATA_SOURCES_COPY), /—|–/);
});
