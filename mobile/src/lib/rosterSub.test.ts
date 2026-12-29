import assert from 'node:assert/strict';
import { test } from 'node:test';

import { subWithoutChipStatus } from './rosterSub.ts';

test('the injury word is not repeated next to the injury chip', () => {
  assert.equal(subWithoutChipStatus('QB · PHI · Injured reserve', true, true), 'QB · PHI');
  assert.equal(subWithoutChipStatus('RB · SF · Questionable', true, true), 'RB · SF');
});

test('without a chip, or without an injury, the line is left alone', () => {
  assert.equal(subWithoutChipStatus('QB · PHI · Injured reserve', false, true), 'QB · PHI · Injured reserve');
  assert.equal(subWithoutChipStatus('RB · SF · Flex', true, false), 'RB · SF · Flex');
  assert.equal(subWithoutChipStatus('QB', true, true), 'QB');
});
