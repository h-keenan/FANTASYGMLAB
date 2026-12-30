import test from 'node:test';
import assert from 'node:assert/strict';

import { simProjectionText } from './simProjection.ts';

test('a missing projection is a dash, a real zero stays 0.0', () => {
  assert.equal(simProjectionText(null), '-');
  assert.equal(simProjectionText(undefined), '-');
  assert.equal(simProjectionText(Number.NaN), '-');
  assert.equal(simProjectionText(0), '0.0');
  assert.equal(simProjectionText(112.349), '112.3');
});
