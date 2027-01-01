import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CONNECT_ADD_LABEL, CONNECT_CONTINUE_LABEL, CONNECT_PRIMARY_LABEL, CONNECT_STEP_BACK_LABEL, connectCtaLabel } from './connectFlow.ts';

test('steps say Continue until the last one, which names the action; Back goes one step back', () => {
  assert.equal(CONNECT_CONTINUE_LABEL, 'Continue');
  assert.equal(CONNECT_PRIMARY_LABEL, 'Continue');
  assert.equal(CONNECT_STEP_BACK_LABEL, 'Back');
  assert.equal(CONNECT_ADD_LABEL, 'Add league');
  assert.equal(connectCtaLabel(0), 'Pick a league');
  assert.equal(connectCtaLabel(1), 'Add 1 league');
  assert.equal(connectCtaLabel(3), 'Add 3 leagues');
});
