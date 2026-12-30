import assert from 'node:assert/strict';
import test from 'node:test';

import { simConflictNotice } from './simConflict.ts';

test('the conflict notice says reloaded only when it was, and says so when the reload failed', () => {
  assert.match(simConflictNotice(true), /We reloaded it/);
  assert.doesNotMatch(simConflictNotice(false), /We reloaded it/);
  assert.match(simConflictNotice(false), /could not reload/);
});
