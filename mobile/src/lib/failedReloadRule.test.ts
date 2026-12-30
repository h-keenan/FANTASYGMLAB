import test from 'node:test';
import assert from 'node:assert/strict';

import { showBlockingError, showRefreshFailedNote } from './failedReloadRule.ts';

test('the error screen is only for a page with no data', () => {
  assert.equal(showBlockingError('x', false), true);
  assert.equal(showBlockingError('x', true), false);
  assert.equal(showBlockingError(null, false), false);
  assert.equal(showRefreshFailedNote('x', true), true);
  assert.equal(showRefreshFailedNote('x', false), false);
});
